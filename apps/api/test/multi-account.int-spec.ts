import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  accountResponseSchema,
  API_ERRORS,
  errorResponseSchema,
  reloadTicketCreateResponseSchema,
  sessionResponseSchema,
  syncChangesResponseSchema,
} from '@ruvee/contracts';
import { uuidToBytes } from '@ruvee/crypto';
import pg from 'pg';
import type request from 'supertest';
import { AccountError, isServed, listAccounts, setAccountDisabled } from '../src/admin/accounts.js';
import { applyRuntimeGrants } from '../src/admin/database-roles.js';
import { pgToolsFromEnv } from '../src/admin/pg-tools.js';
import {
  completeRestore,
  createBackup,
  issueReopenCode,
  knownMigrations,
  restoreBackup,
  reviewRestore,
  type BackupResult,
} from '../src/admin/server-restore.js';
import {
  registerAccount,
  sessionCookie,
  startHarness,
  WRITE_HEADERS,
  type Harness,
} from './support/api-harness.js';
import { testBackupKey, type TestBackupKey } from './support/backup-keys.js';
import { loginDevice, proofNonce, signOperation } from './support/device-proof.js';
import {
  reopenCompleteBody,
  reopenCookie,
  reopenMaterial,
  reopenWithKit,
  reopenWithPassword,
  unwrapReopenMaterial,
} from './support/reopen-client.js';
import {
  finishRegistration,
  startRegistration,
  syntheticAccount,
  type SyntheticAccount,
} from './support/synthetic-client.js';
import { createTempDatabase, migrate, query } from './support/temp-database.js';
import { VaultWriter } from './support/vault-writer.js';

/**
 * Several accounts on one server (authentication.md §3), each with a private vault: inviting,
 * keeping them apart, turning one off, and a restore that each owner reopens for themselves
 * (backup-restore.md §3.13). Real database, OPAQUE, envelopes and dumps; synthetic data only.
 */

const SERVER_URL = process.env.DATABASE_URL ?? '';
const NEW_PASSWORD = 'synthetic reopened passphrase 3c7a';
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

function expectError(res: request.Response | undefined, code: keyof typeof API_ERRORS) {
  if (!res) throw new Error('no response');
  expect(res.status, res.text).toBe(API_ERRORS[code].status);
  expect(errorResponseSchema.parse(res.body).error).toBe(code);
}

function recoverWithKit(h: Harness, a: SyntheticAccount, deviceId = a.crypto.generateUuid()) {
  const keys = a.crypto.deriveRecoveryKeys(a.crypto.parseRecoveryKey(a.recoveryKeyText));
  return h.post('/api/v1/recovery/start', {
    username: a.username,
    recoveryAuthKey: b64(keys.recoveryAuthKey),
    device: { id: deviceId, platform: 'web' },
  });
}

async function asOperator<T>(url: string, run: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await run(c);
  } finally {
    await c.end();
  }
}
const disable = (h: Harness, a: SyntheticAccount, off: boolean) =>
  asOperator(h.db.operator.url, (c) => setAccountDisabled(c, a.username, off));

async function clearLimits(h: Harness) {
  await query(h.db.url, 'DELETE FROM rate_windows');
  await query(h.db.url, 'DELETE FROM auth_throttle');
}

/** What registration sends, up to the finish request. */
async function prepareRegistration(h: Harness, a: SyntheticAccount) {
  const token = await h.bootstrapToken();
  const reg = startRegistration();
  const start = await h.post('/api/v1/auth/register/start', {
    bootstrapToken: token,
    username: a.username,
    registrationRequest: reg.registrationRequest,
  });
  expect(start.status, start.text).toBe(200);
  const record = finishRegistration(
    reg.clientRegistrationState,
    (start.body as { registrationResponse: string }).registrationResponse,
  );
  return { token, body: a.finish(record, token) };
}

describe('several accounts on one server', () => {
  let h: Harness;
  let a: SyntheticAccount;
  let b: SyntheticAccount;
  let cookieA: string;
  let cookieB: string;
  let itemB: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = SERVER_URL;
    vi.resetModules();
    h = await startHarness();
    a = await syntheticAccount('synthetic-multi-a');
    b = await syntheticAccount('synthetic-multi-b');
    cookieA = await registerAccount(h, a);
    cookieB = await registerAccount(h, b);
    const writerA = new VaultWriter(h, a, cookieA);
    await writerA.add();
    await writerA.add({ v: 1, type: 'note', title: 'Only A' });
    const writerB = new VaultWriter(h, b, cookieB);
    await writerB.add();
    itemB = (await writerB.add({ v: 1, type: 'note', title: 'Only B' })) ?? '';
  }, 120_000);
  afterAll(async () => {
    await (h as Harness | undefined)?.close();
  });
  beforeEach(async () => {
    await clearLimits(h);
  });

  describe('invitations (INV-20)', () => {
    it('refuses a username that is taken, only to a token holder, and keeps the token usable', async () => {
      const token = await h.bootstrapToken();
      const start = (bootstrapToken: string, username: string) =>
        h.post('/api/v1/auth/register/start', {
          bootstrapToken,
          username,
          registrationRequest: startRegistration().registrationRequest,
        });
      expectError(await start(token, a.username), 'username_taken');
      // Without a token nobody learns which usernames exist.
      expectError(await start(b64(randomBytes(32)), a.username), 'bootstrap_failed');
      expect((await start(token, 'synthetic-multi-free')).status).toBe(200);
    });

    it('lets one of two simultaneous registrations of one username win', async () => {
      const one = await syntheticAccount('synthetic-multi-race');
      const two = await syntheticAccount('synthetic-multi-race');
      const bodies = [await prepareRegistration(h, one), await prepareRegistration(h, two)];
      const results = await Promise.all(
        bodies.map((p) => h.post('/api/v1/auth/register/finish', p.body)),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expectError(
        results.find((r) => r.status === 409),
        'username_taken',
      );
    });

    it('creates one account per token, also when it is used twice at once', async () => {
      const one = await syntheticAccount('synthetic-multi-token-1');
      const first = await prepareRegistration(h, one);
      const two = await syntheticAccount('synthetic-multi-token-2');
      const reg = startRegistration();
      const start = await h.post('/api/v1/auth/register/start', {
        bootstrapToken: first.token,
        username: two.username,
        registrationRequest: reg.registrationRequest,
      });
      const second = two.finish(
        finishRegistration(
          reg.clientRegistrationState,
          (start.body as { registrationResponse: string }).registrationResponse,
        ),
        first.token,
      );
      const results = await Promise.all(
        [first.body, second].map((body) => h.post('/api/v1/auth/register/finish', body)),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 401]);
    });

    it("cannot register over another account's ids", async () => {
      for (const taken of [
        { accountId: b.accountId },
        { deviceId: b.deviceId },
        { vaultId: b.vaultId },
      ]) {
        const c = await syntheticAccount('synthetic-multi-ids');
        const { token, body } = await prepareRegistration(h, c);
        const accountId = taken.accountId ?? c.accountId;
        const deviceId = taken.deviceId ?? c.deviceId;
        const vaultId = taken.vaultId ?? c.vaultId;
        // Signed for the ids it claims, so only the ids themselves are refused.
        const base = {
          operation: 'register' as const,
          accountId: uuidToBytes(accountId),
          binding: c.crypto.setupBinding(Buffer.from(token, 'base64url')),
          nonce: new Uint8Array(32),
          payload: c.crypto.proofPayload('register', [
            ...[
              body.registrationRecord,
              body.devicePublicKey,
              body.akVerifyKey,
              body.keys.wrappedAkPassword,
              body.keys.wrappedAkRecovery,
              body.keys.recoveryVerifier,
              body.keys.keyset,
            ].map((text) => new Uint8Array(Buffer.from(text, 'base64url'))),
            uuidToBytes(vaultId),
          ]),
        };
        const res = await h.post('/api/v1/auth/register/finish', {
          ...body,
          accountId,
          device: { ...body.device, id: deviceId },
          vault: { ...body.vault, id: vaultId },
          proof: {
            device: b64(
              c.crypto.signDeviceProof({
                ...base,
                deviceId: uuidToBytes(deviceId),
                secretKey: c.deviceKey.secretKey,
              }),
            ),
            accountKey: b64(
              c.crypto.signAccountProof({
                ...base,
                accountKeyId: c.accountKeyId,
                accountKeyEpoch: 1,
                accountKey: c.accountKey,
              }),
            ),
          },
        });
        expectError(res, 'invalid_request');
        // Nothing was created and the token was not spent.
        expect(
          await query(h.db.url, 'SELECT 1 FROM accounts WHERE username_normalized = $1', [
            c.username,
          ]),
        ).toEqual([]);
        expect(
          await query(
            h.db.url,
            `SELECT 1 FROM bootstrap_tokens WHERE used_at IS NULL AND token_hash = sha256($1)`,
            [Buffer.from(token, 'base64url')],
          ),
        ).toHaveLength(1);
      }
      expect((await h.get('/api/v1/vault', cookieB)).body).toMatchObject({ vaultId: b.vaultId });
    });

    it('junk tokens are limited, and never keep a real invitation out', async () => {
      const junk = async () =>
        (
          await h.post('/api/v1/auth/register/start', {
            bootstrapToken: b64(randomBytes(32)),
            username: 'synthetic-multi-junk',
            registrationRequest: startRegistration().registrationRequest,
          })
        ).status;
      const statuses = await Promise.all(Array.from({ length: 25 }, junk));
      expect(statuses.filter((s) => s === 401)).toHaveLength(10);
      expect(statuses.filter((s) => s === 429)).toHaveLength(15);
      const invited = await syntheticAccount('synthetic-multi-invited');
      await registerAccount(h, invited);
    });
  });

  describe('one account never reaches another', () => {
    it("lists and syncs only its own data, and says nothing of the other's", async () => {
      const own = [
        '/api/v1/account',
        '/api/v1/account/keys',
        '/api/v1/account/events',
        '/api/v1/devices',
        '/api/v1/devices/current',
        '/api/v1/sessions',
        '/api/v1/vault',
        '/api/v1/sync/changes?since=0',
      ];
      const idsOf = (x: SyntheticAccount) => [x.accountId, x.deviceId, x.vaultId, x.username];
      for (const path of own) {
        const res = await h.get(path, cookieA);
        expect(res.status, `${path} ${res.text}`).toBe(200);
        for (const id of [...idsOf(b), itemB]) expect(res.text, path).not.toContain(id);
      }
      const pulled = syncChangesResponseSchema.parse(
        (await h.get('/api/v1/sync/changes?since=0', cookieB)).body,
      );
      expect(pulled.items.map((i) => i.itemId)).toEqual([itemB]);
    });

    it("cannot commit to the other's vault", async () => {
      const intruder = new VaultWriter(h, { ...a, vaultId: b.vaultId }, cookieA);
      intruder.seq = 2;
      await expect(intruder.add({ v: 1, type: 'note', title: 'Intruder' })).rejects.toThrow(/404/);
      expect((await h.get('/api/v1/vault', cookieB)).body).toMatchObject({ currentSeq: 2 });
    });

    it("cannot end the other's sessions or devices", async () => {
      const [sessionB] = await query<{ id: string }>(
        h.db.url,
        'SELECT id FROM sessions WHERE account_id = $1 AND revoked_at IS NULL',
        [b.accountId],
      );
      const del = await h
        .http()
        .delete(`/api/v1/sessions/${sessionB?.id ?? ''}`)
        .set(WRITE_HEADERS)
        .set('Cookie', cookieA);
      expectError(del, 'not_found');
      const reason = 'lost';
      const res = await h.post(
        `/api/v1/devices/${b.deviceId}/revoke`,
        {
          reason,
          ...signOperation(a, 'device_revoke', await proofNonce(h, cookieA, 'device_revoke'), [
            uuidToBytes(b.deviceId),
            new TextEncoder().encode(reason),
          ]),
        },
        cookieA,
      );
      expectError(res, 'not_found');
      expect((await h.get('/api/v1/vault', cookieB)).status).toBe(200);
      const [device] = await query<{ status: string }>(
        h.db.url,
        'SELECT status FROM devices WHERE id = $1',
        [b.deviceId],
      );
      expect(device?.status).toBe('active');
    });

    it("cannot see, join, answer or cancel the other's pairing", async () => {
      const pairingId = randomBytes(16).toString('base64url');
      expect((await h.post('/api/v1/pairings', { pairingId }, cookieB)).status).toBe(201);
      const path = `/api/v1/pairings/${pairingId}`;
      expectError(await h.get(path, cookieA), 'not_found');
      // A device of A that waits to be enrolled, which is who may join a pairing.
      const waiting = sessionCookie(
        await loginDevice(h, a, { deviceId: a.crypto.generateUuid(), prove: false }),
      );
      expectError(
        await h.post(
          `${path}/request`,
          {
            epk: b64(randomBytes(32)),
            platform: 'web',
            devicePublicKey: b64(a.crypto.generateDeviceKey().publicKey),
            mac: b64(randomBytes(32)),
          },
          waiting,
        ),
        'not_found',
      );
      expectError(
        await h.post(
          `${path}/approve`,
          {
            ciphertext: b64(randomBytes(80)),
            mac: b64(randomBytes(32)),
            nonce: b64(randomBytes(32)),
            proof: { device: b64(randomBytes(64)) },
          },
          cookieA,
        ),
        'not_found',
      );
      expectError(await h.post(`${path}/complete`, {}, cookieA), 'not_found');
      expectError(
        await h.http().delete(path).set(WRITE_HEADERS).set('Cookie', cookieA),
        'not_found',
      );
      expect((await h.get(path, cookieB)).status).toBe(200);
    });

    it("cannot use the other's reload ticket", async () => {
      const ticket = reloadTicketCreateResponseSchema.parse(
        (await h.post('/api/v1/reload-tickets', { idleSeconds: 900 }, cookieB).expect(201)).body,
      );
      const { ticketId } = ticket;
      expectError(
        await h.post('/api/v1/reload-tickets/redeem', { ticketId }, cookieA),
        'not_found',
      );
      expectError(
        await h.post('/api/v1/reload-tickets/heartbeat', { ticketId, active: true }, cookieA),
        'not_found',
      );
      expect(
        (await h.post('/api/v1/reload-tickets/redeem', { ticketId }, cookieB)).body,
      ).toMatchObject({ serverHalf: ticket.serverHalf });
    });

    it("gets nothing from the other's device id at login or recovery", async () => {
      // A's password with B's device id: an unknown device, never B's.
      const res = await loginDevice(h, a, { deviceId: b.deviceId, prove: false });
      const session = sessionResponseSchema.parse(res.body);
      expect(session.device.status).toBe('pending');
      expect(session.device.id).not.toBe(b.deviceId);
      expectError(await recoverWithKit(h, a, b.deviceId), 'recovery_failed');
    });
  });

  describe('turning an account off (ruvee-admin account-disable)', () => {
    let c: SyntheticAccount;
    let cookieC: string;
    beforeAll(async () => {
      c = await syntheticAccount('synthetic-multi-leaver');
      cookieC = await registerAccount(h, c);
    });

    it('ends its sessions and refuses its password and kit; the others notice nothing', async () => {
      const recovery = await recoverWithKit(h, c);
      expect(recovery.status).toBe(200);
      const recoveryCookie =
        (recovery.headers['set-cookie'] as unknown as string[])[0]?.split(';')[0] ?? '';
      await disable(h, c, true);
      expectError(await h.get('/api/v1/vault', cookieC), 'unauthenticated');
      expectError(await h.get('/api/v1/recovery/material', recoveryCookie), 'unauthenticated');
      expectError(await loginDevice(h, c), 'account_disabled');
      expectError(await recoverWithKit(h, c), 'account_disabled');
      expect((await h.get('/api/v1/vault', cookieA)).status).toBe(200);
      const listed = await asOperator(h.db.operator.url, listAccounts);
      expect(listed.find((x) => x.username === c.username)?.state).toBe('off');
      expect(listed.find((x) => x.username === a.username)?.state).toBe('open');
    });

    it('knows whether a running API serves the database it changed', async () => {
      // The API under test serves its own database; none serves `postgres` beside it.
      expect(await asOperator(h.db.operator.url, isServed)).toBe(true);
      const other = new URL(h.db.operator.url);
      other.pathname = '/postgres';
      expect(await asOperator(other.href, isServed)).toBe(false);
    });

    it('says so only to someone who holds a credential', async () => {
      // A wrong password fails in the client; the server's own answer to garbage is generic.
      await expect(loginDevice(h, c, { password: 'synthetic wrong guess 9' })).rejects.toThrow(
        /OPAQUE refused/,
      );
      expectError(
        await h.post('/api/v1/recovery/start', {
          username: c.username,
          recoveryAuthKey: b64(randomBytes(32)),
          device: { id: c.crypto.generateUuid(), platform: 'web' },
        }),
        'recovery_failed',
      );
    });

    it('refuses a session that slipped in while it was turned off', async () => {
      // As if a login had committed just after the operator ended the sessions.
      await query(
        h.db.url,
        'UPDATE sessions SET revoked_at = NULL, revoke_reason = NULL WHERE account_id = $1',
        [c.accountId],
      );
      expectError(await h.get('/api/v1/vault', cookieC), 'unauthenticated');
    });

    it('turns on again with its vault, and nothing from before comes back', async () => {
      await disable(h, c, false);
      expectError(await h.get('/api/v1/vault', cookieC), 'unauthenticated');
      const again = await loginDevice(h, c);
      expect(again.status, again.text).toBe(200);
      expect((await h.get('/api/v1/vault', sessionCookie(again))).body).toMatchObject({
        vaultId: c.vaultId,
      });
      await expect(disable(h, c, false)).rejects.toThrow(AccountError);
      await expect(
        asOperator(h.db.operator.url, (x) => setAccountDisabled(x, 'nobody-here', true)),
      ).rejects.toThrow(/no account/);
    });

    it('the API role cannot turn an account on or off', async () => {
      await asOperator(h.db.runtime.url, async (x) => {
        await expect(x.query('UPDATE accounts SET disabled_at = NULL')).rejects.toMatchObject({
          code: '42501',
        });
      });
    });
  });
});

describe('a restore of several accounts: each owner reopens their own', () => {
  let source: Harness;
  let h: Harness;
  let a: SyntheticAccount;
  let b: SyntheticAccount;
  let off: SyntheticAccount;
  let sourceCookieB: string;
  let key: TestBackupKey;
  let outDir: string;
  let backup: BackupResult;
  let restoreId: string;
  let codeA: string;
  let cookieA: string;

  async function restored() {
    process.env.DATABASE_URL = SERVER_URL;
    const db = await createTempDatabase();
    const result = await restoreBackup({
      manifestPath: backup.manifestPath,
      identityPath: key.identityPath,
      trustedDigest: backup.digest,
      targetDatabaseUrl: db.operator.url,
      runtimeRole: db.runtime.name,
      tools: pgToolsFromEnv(),
      migrate,
      knownMigrations: knownMigrations(new URL('../prisma/migrations', import.meta.url).pathname),
    });
    if (!('removed' in result)) throw new Error('restore stopped');
    return { db, restoreId: result.restoreId };
  }
  const codeFor = async (account: SyntheticAccount) =>
    (await issueReopenCode(h.db.operator.url, { restoreId, username: account.username })).code;

  /** The whole password-path reopening of one account; returns its new normal session. */
  async function reopen(account: SyntheticAccount, code: string): Promise<string> {
    const started = await reopenWithPassword(h, account, code);
    expect(started.finish?.status, started.finish?.text).toBe(200);
    const cookie = reopenCookie(started.finish as request.Response);
    const material = await reopenMaterial(h, cookie);
    const { body } = await reopenCompleteBody(
      h,
      account,
      cookie,
      material,
      unwrapReopenMaterial(account, material, {}),
      NEW_PASSWORD,
    );
    const done = await h.post('/api/v1/reopen/complete', body, cookie);
    expect(done.status, done.text).toBe(200);
    return sessionCookie(done);
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = SERVER_URL;
    vi.resetModules();
    source = await startHarness();
    a = await syntheticAccount('synthetic-restore-a');
    b = await syntheticAccount('synthetic-restore-b');
    off = await syntheticAccount('synthetic-restore-off');
    const sourceCookieA = await registerAccount(source, a);
    sourceCookieB = await registerAccount(source, b);
    await registerAccount(source, off);
    for (const [account, cookie] of [
      [a, sourceCookieA],
      [b, sourceCookieB],
    ] as const) {
      const writer = new VaultWriter(source, account, cookie);
      await writer.add();
      await writer.add({ v: 1, type: 'note', title: `Of ${account.username}` });
    }
    await disable(source, off, true);
    key = await testBackupKey();
    outDir = mkdtempSync(join(tmpdir(), 'ruvee-multi-it-'));
    backup = await createBackup({
      databaseUrl: source.db.operator.url,
      outDir,
      tools: pgToolsFromEnv(),
      recipient: key.recipient,
      syntheticTestOnly: true,
      config: {
        publicOrigin: 'http://127.0.0.1:3100',
        sessionCookieSecure: 'true',
        extensionOrigins: '',
      },
    });
    const target = await restored();
    restoreId = target.restoreId;
    vi.resetModules();
    h = await startHarness({ database: target.db });
  }, 180_000);
  afterAll(async () => {
    await (h as Harness | undefined)?.close();
    await (source as Harness | undefined)?.close();
    if (outDir) rmSync(outDir, { recursive: true, force: true });
    (key as TestBackupKey | undefined)?.drop();
  });
  beforeEach(async () => {
    await clearLimits(h);
  });

  it('reviews every account with its own devices, and issues no code before the review ends', async () => {
    const review = await reviewRestore(h.db.operator.url);
    expect(review.accounts.map((x) => [x.username, x.disabled, x.reopening])).toEqual([
      [a.username, false, 'not-yet'],
      [b.username, false, 'not-yet'],
      [off.username, true, 'not-yet'],
    ]);
    expect(review.accounts.map((x) => x.devices.map((d) => d.id))).toEqual([
      [a.deviceId],
      [b.deviceId],
      [off.deviceId],
    ]);
    await expect(codeFor(a)).rejects.toMatchObject({ stage: 'complete' });
    const done = await completeRestore(h.db.operator.url, {
      restoreId,
      devicesReviewed: true,
      acceptRestoredCredentials: true,
    });
    expect(done.locked).toEqual([a.username, b.username, off.username]);
  });

  it('opens nothing by itself: every restored session, password and kit is refused', async () => {
    for (const account of [a, b]) {
      expectError(await loginDevice(h, account), 'reopening');
      expectError(await recoverWithKit(h, account), 'reopening');
    }
    expectError(await h.get('/api/v1/vault', sourceCookieB), 'reopening');
    expectError(await loginDevice(h, off), 'account_disabled');
    await expect(codeFor(off)).rejects.toThrow(/turned off/);
    await expect(
      issueReopenCode(h.db.operator.url, { restoreId, username: 'nobody-here' }),
    ).rejects.toThrow(/no account/);
  });

  it("one account's code works for no other account", async () => {
    codeA = await codeFor(a);
    const start = await reopenWithPassword(h, b, codeA);
    expectError(start.start, 'reopen_failed');
    expectError(await reopenWithKit(h, b, codeA), 'reopen_failed');
  });

  it('A reopens; B stays closed on every normal path, and B in progress is not disturbed', async () => {
    const codeB = await codeFor(b);
    const startedB = await reopenWithPassword(h, b, codeB);
    const cookieB = reopenCookie(startedB.finish as request.Response);

    // Issuing B's code left A's usable, and A's reopening opens only A.
    cookieA = await reopen(a, codeA);
    expect((await h.get('/api/v1/vault', cookieA)).body).toMatchObject({ vaultId: a.vaultId });
    expectError(await loginDevice(h, b), 'reopening');
    expectError(await recoverWithKit(h, b), 'reopening');
    expectError(await h.get('/api/v1/vault', sourceCookieB), 'reopening');
    const refresh = b64(randomBytes(32));
    expectError(await h.post('/api/v1/auth/refresh', { refreshToken: refresh }), 'unauthenticated');

    // B's reopening, begun before A finished, still works; then B's new code ends only B's.
    expect((await reopenMaterial(h, cookieB)).accountId).toBe(b.accountId);
    await codeFor(b);
    expectError(await h.get('/api/v1/reopen/material', cookieB), 'unauthenticated');
    expect((await h.get('/api/v1/vault', cookieA)).status).toBe(200);
    await expect(codeFor(a)).rejects.toThrow(/already open/);
    const review = await reviewRestore(h.db.operator.url);
    expect(review.accounts.map((x) => x.reopening)).toEqual(['done', 'waiting', 'waiting']);
  });

  it('a session or token of a locked account is refused even if it looks live', async () => {
    // The restore revoked them all; this is the lock alone (a row written behind the API's back).
    await query(
      h.db.url,
      `UPDATE sessions SET revoked_at = NULL, revoke_reason = NULL
       WHERE account_id = $1 AND kind = 'cookie'`,
      [b.accountId],
    );
    expectError(await h.get('/api/v1/vault', sourceCookieB), 'reopening');
    await query(
      h.db.url,
      `UPDATE sessions SET revoked_at = now(), revoke_reason = 'restored'
       WHERE account_id = $1 AND revoked_at IS NULL`,
      [b.accountId],
    );
  });

  it('a new account can join meanwhile, and is not told about a restore it was never in', async () => {
    const late = await syntheticAccount('synthetic-restore-late');
    const cookie = await registerAccount(h, late);
    const own = accountResponseSchema.parse((await h.get('/api/v1/account', cookie)).body);
    expect(own.lastRestore).toBeNull();
    const seenByA = accountResponseSchema.parse((await h.get('/api/v1/account', cookieA)).body);
    expect(seenByA.lastRestore?.restoreId).toBe(restoreId);
  });

  it('turning B off revokes its code; on again, B still has to reopen', async () => {
    const code = await codeFor(b);
    await disable(h, b, true);
    expectError((await reopenWithPassword(h, b, code)).start, 'reopen_failed');
    await disable(h, b, false);
    expectError((await reopenWithPassword(h, b, code)).start, 'reopen_failed');
    expectError(await loginDevice(h, b), 'reopening');
  });

  it('B reopens with their own code, and both vaults are as in the backup', async () => {
    const cookieB = await reopen(b, await codeFor(b));
    for (const [account, cookie] of [
      [a, cookieA],
      [b, cookieB],
    ] as const) {
      const state = (await h.get('/api/v1/vault', cookie)).body as Record<string, unknown>;
      expect(state).toMatchObject({ vaultId: account.vaultId, currentSeq: 2 });
      await clearLimits(h);
      const login = await loginDevice(h, account, { password: NEW_PASSWORD });
      expect(login.status, login.text).toBe(200);
    }
  });

  it('fails closed when the lock cannot be read', async () => {
    const cookie = sessionCookie(await loginDevice(h, a, { password: NEW_PASSWORD }));
    const fn = 'FUNCTION ruvee_control.account_locked(uuid)';
    await query(h.db.url, `REVOKE EXECUTE ON ${fn} FROM "${h.db.runtime.name}"`);
    expectError(await h.get('/api/v1/vault', cookie), 'maintenance');
    expectError(await loginDevice(h, a, { password: NEW_PASSWORD }), 'maintenance');
    await query(h.db.url, `GRANT EXECUTE ON ${fn} TO "${h.db.runtime.name}"`);
    expect((await h.get('/api/v1/vault', cookie)).status).toBe(200);
  });

  it('grant-runtime moves a restore from before the locks to one lock per account', async () => {
    const old = await restored();
    try {
      // What the previous version left behind: no lock table, and a guard in `reopening`.
      await query(
        old.db.url,
        `DROP TABLE ruvee_control.restore_locks CASCADE;
         UPDATE ruvee_control.restore_guard SET state = 'reopening'`,
      );
      const grant = () =>
        asOperator(old.db.operator.url, async (c) => {
          await c.query('BEGIN');
          await applyRuntimeGrants(c, old.db.runtime.name);
          await c.query('COMMIT');
        });
      await grant();
      const states = async () =>
        (await reviewRestore(old.db.operator.url)).accounts.map((x) => x.reopening);
      expect(await states()).toEqual(['waiting', 'waiting', 'waiting']);
      // Run again after one account reopened: it stays open.
      await query(
        old.db.url,
        'UPDATE ruvee_control.restore_locks SET unlocked_at = now() WHERE account_id = $1',
        [a.accountId],
      );
      await grant();
      expect(await states()).toEqual(['done', 'waiting', 'waiting']);
    } finally {
      await old.db.drop();
    }
  }, 120_000);

  it("the backup's manifest names no account", () => {
    const manifest = readFileSync(backup.manifestPath, 'utf8');
    for (const x of [a, b, off]) expect(manifest).not.toContain(x.username);
  });
});
