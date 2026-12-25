import { uuidToBytes } from '@ruvee/crypto';
import {
  API_ERRORS,
  errorResponseSchema,
  recoveryMaterialResponseSchema,
  recoveryStartResponseSchema,
  registerStartResponseSchema,
  sessionResponseSchema,
  loginStartResponseSchema,
} from '@ruvee/contracts';
import type request from 'supertest';
import { ThrottleService } from '../src/auth/throttle.service.js';
import { startHarness, type Harness } from './support/api-harness.js';
import { signCompletion } from './support/device-proof.js';
import {
  finishRegistration,
  startRegistration,
  syntheticAccount,
  type SyntheticAccount,
  startLogin,
  finishLogin,
  SYNTHETIC_PASSWORD,
} from './support/synthetic-client.js';

/**
 * SC-8 (docs/mobile/shared-change-requests.md): a mobile app creates an account and recovers one
 * with bearer tokens, as it logs in; the web keeps its cookies. A recovery session's credential
 * must arrive the way its device's platform uses: a mobile device's only as a bearer token, a web
 * device's only as its HttpOnly cookie.
 */

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const unb64 = (text: string) => new Uint8Array(Buffer.from(text, 'base64url'));
const NEW_PASSWORD = 'synthetic mobile recovered passphrase 41cd';

function expectError(res: request.Response, code: keyof typeof API_ERRORS) {
  expect(res.status, res.text).toBe(API_ERRORS[code].status);
  expect(errorResponseSchema.parse(res.body).error).toBe(code);
}

function cookies(res: request.Response): string[] {
  return (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
}

describe('SC-8: account setup and recovery on a mobile app (real database)', () => {
  let h: Harness;
  let account: SyntheticAccount;

  beforeAll(async () => {
    h = await startHarness();
    account = await syntheticAccount('synthetic-mobile-registrant');
  }, 60_000);

  afterAll(async () => {
    await h.close();
  });

  beforeEach(async () => {
    await h.app.get(ThrottleService).clearIpWindows();
  });

  it('registers an Android device with bearer tokens and no cookie', async () => {
    const token = await h.bootstrapToken();
    const reg = startRegistration();
    const start = await h
      .post('/api/v1/auth/register/start', {
        bootstrapToken: token,
        username: account.username,
        registrationRequest: reg.registrationRequest,
      })
      .expect(200);
    const record = finishRegistration(
      reg.clientRegistrationState,
      registerStartResponseSchema.parse(start.body).registrationResponse,
    );
    const body = account.finish(record, token);
    const res = await h.post('/api/v1/auth/register/finish', {
      ...body,
      device: { ...body.device, platform: 'android' },
    });
    expect(res.status, res.text).toBe(201);
    expect(cookies(res)).toEqual([]);
    const session = sessionResponseSchema.parse(res.body);
    expect(session.proven).toBe(true);
    const tokens = session.tokens;
    if (!tokens) throw new Error('no tokens');
    const current = await h.get('/api/v1/devices/current', `Bearer ${tokens.accessToken}`);
    expect(current.status, current.text).toBe(200);
  });

  // The pending login is sealed with its platform (D-32): the seal must accept every platform.
  it.each(['android', 'ios'] as const)('logs in on %s with bearer tokens', async (platform) => {
    const client = startLogin(SYNTHETIC_PASSWORD);
    const start = await h.post('/api/v1/auth/login/start', {
      username: account.username,
      startLoginRequest: client.startLoginRequest,
      platform,
    });
    expect(start.status, start.text).toBe(200);
    const pending = loginStartResponseSchema.parse(start.body);
    const finished = finishLogin(client.clientLoginState, pending.loginResponse);
    if (!finished) throw new Error('login rejected');
    const res = await h.post('/api/v1/auth/login/finish', {
      loginId: pending.loginId,
      finishLoginRequest: finished.finishLoginRequest,
    });
    expect(res.status, res.text).toBe(200);
    expect(cookies(res)).toEqual([]);
    const session = sessionResponseSchema.parse(res.body);
    // As for any new device: pending until it is paired (INV-06).
    expect(session.device.status).toBe('pending');
    expect(session.tokens).toBeDefined();
  });

  it('refuses the extension as a registering or recovering platform', async () => {
    const res = await h.post('/api/v1/recovery/start', {
      username: account.username,
      recoveryAuthKey: 'A'.repeat(43),
      device: { id: account.crypto.generateUuid(), platform: 'extension' },
    });
    expectError(res, 'invalid_request');
  });

  it('recovers an Android device: recovery session and new session as bearer tokens', async () => {
    const { crypto } = account;
    const keys = crypto.deriveRecoveryKeys(crypto.parseRecoveryKey(account.recoveryKeyText));
    const start = (platform: 'web' | 'android') =>
      h.post('/api/v1/recovery/start', {
        username: account.username,
        recoveryAuthKey: b64(keys.recoveryAuthKey),
        device: { id: crypto.generateUuid(), platform },
      });

    // A web device's recovery session is a cookie and is refused as a bearer token.
    const web = await start('web');
    expect(web.status, web.text).toBe(200);
    expect(recoveryStartResponseSchema.parse(web.body).recoveryToken).toBeUndefined();
    const webCookie = cookies(web).find((c) => c.startsWith('__Host-ruvee_recovery='));
    if (!webCookie) throw new Error('no recovery cookie');
    const webToken = webCookie.split(';')[0]?.split('=')[1] ?? '';
    expectError(await h.get('/api/v1/recovery/material', `Bearer ${webToken}`), 'unauthenticated');

    // A mobile device's is a bearer token in the body, with no cookie, refused as a cookie.
    const mobile = await start('android');
    expect(mobile.status, mobile.text).toBe(200);
    expect(cookies(mobile)).toEqual([]);
    const started = recoveryStartResponseSchema.parse(mobile.body);
    const recoveryToken = started.recoveryToken;
    if (!recoveryToken) throw new Error('no recovery token');
    const bearer = `Bearer ${recoveryToken}`;
    expectError(
      await h.get('/api/v1/recovery/material', `__Host-ruvee_recovery=${recoveryToken}`),
      'unauthenticated',
    );
    // Only the recovery endpoints accept it.
    expectError(await h.get('/api/v1/account/keys', bearer), 'unauthenticated');
    // As for other bearer requests, a write needs no CSRF header: the token is the credential.
    const nonce = await h
      .http()
      .post('/api/v1/recovery/proof-nonce')
      .set('Authorization', bearer)
      .send({ operation: 'recovery_complete' });
    expect(nonce.status, nonce.text).toBe(200);

    const material = recoveryMaterialResponseSchema.parse(
      (await h.get('/api/v1/recovery/material', bearer).expect(200)).body,
    );
    const accountId = uuidToBytes(account.accountId);
    const ak = crypto.unwrapAccountKeyForRecovery({
      recoveryWrapKey: keys.recoveryWrapKey,
      recoveryKeyId: unb64(material.recoveryKeyId),
      accountId,
      accountKeyId: unb64(material.akId),
      accountKeyEpoch: material.akEpoch,
      envelope: unb64(material.wrappedAkRecovery),
    });
    const keyset = crypto.openKeyset({
      accountKey: ak,
      accountKeyId: unb64(material.akId),
      accountId,
      keysetVersion: material.keysetVersion,
      envelope: unb64(material.keyset),
    });
    const reg = startRegistration(NEW_PASSWORD);
    const regStart = await h
      .post(
        '/api/v1/recovery/password/start',
        { registrationRequest: reg.registrationRequest },
        bearer,
      )
      .expect(200);
    const record = finishRegistration(
      reg.clientRegistrationState,
      registerStartResponseSchema.parse(regStart.body).registrationResponse,
      NEW_PASSWORD,
    );
    const saltPw = crypto.generatePasswordSalt();
    const auk = crypto.deriveAccountUnlockKey({
      password: NEW_PASSWORD,
      passwordSalt: saltPw,
      profile: 1,
      secretKey: keyset.secretKey,
      accountId,
    });
    const rotated = crypto.generateRecoveryKey();
    const rotatedKeys = crypto.deriveRecoveryKeys(rotated.recoveryKey);
    const body = {
      registrationRecord: record,
      kdfProfile: 1,
      saltPw: b64(saltPw),
      wrappedAkPassword: b64(
        crypto.wrapAccountKey({
          accountUnlockKey: auk,
          accountKey: ak,
          accountId,
          accountKeyId: unb64(material.akId),
          accountKeyEpoch: material.akEpoch,
          profile: 1,
          passwordSalt: saltPw,
        }),
      ),
      recoveryKeyId: b64(rotated.recoveryKeyId),
      wrappedAkRecovery: b64(
        crypto.wrapAccountKeyForRecovery({
          recoveryWrapKey: rotatedKeys.recoveryWrapKey,
          recoveryKeyId: rotated.recoveryKeyId,
          accountId,
          accountKeyId: unb64(material.akId),
          accountKeyEpoch: material.akEpoch,
          accountKey: ak,
        }),
      ),
      recoveryVerifier: b64(crypto.recoveryVerifier(rotatedKeys.recoveryAuthKey)),
      expectedRowVersion: material.rowVersion,
    };
    const signed = await signCompletion(h, account, bearer, 'recovery_complete', body, {
      deviceKey: crypto.generateDeviceKey(),
      deviceId: started.deviceId,
    });
    const done = await h.post('/api/v1/recovery/complete', signed, bearer);
    expect(done.status, done.text).toBe(200);
    expect(cookies(done)).toEqual([]);
    const session = sessionResponseSchema.parse(done.body);
    expect(session.device).toEqual({ id: started.deviceId, status: 'active' });
    const tokens = session.tokens;
    if (!tokens) throw new Error('no tokens');
    expect((await h.get('/api/v1/devices/current', `Bearer ${tokens.accessToken}`)).status).toBe(
      200,
    );
    // Completion ended every other session, the recovery session included.
    expectError(await h.get('/api/v1/recovery/material', bearer), 'unauthenticated');
  });
});
