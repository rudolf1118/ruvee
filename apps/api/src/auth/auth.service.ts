import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  OPAQUE_CONFIG_ID,
  type LoginFinishRequest,
  type LoginStartRequest,
  type LoginStartResponse,
  type ProofNonceOperation,
  type ReauthStartRequest,
  type RegisterFinishRequest,
  type RegisterStartRequest,
  type SessionProofRequest,
  type SessionResponse,
  type RefreshRequest,
  type TokenPair,
} from '@ruvee/contracts';
import { ApiException } from '../common/api-exception.js';
import { uuidToBytes } from '@ruvee/crypto';
import { envelopeHeaderOk, fromBase64url, sha256, toBase64url } from '../common/secrets.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { MaintenanceService } from '../maintenance/maintenance.service.js';
import { SecurityEventsService } from '../security-events/security-events.service.js';
import { ProofService, SETUP_NONCE } from '../sessions/proof.service.js';
import { SessionService, type AuthenticatedSession } from '../sessions/session.service.js';
import { LoginStateStore } from './login-state.store.js';
import { OpaqueServerService } from './opaque-server.service.js';
import { loginSubject, ThrottleService } from './throttle.service.js';

export interface ClientContext {
  readonly ip: string | undefined;
  readonly userAgent: string | undefined;
}

export interface CookieSession {
  readonly body: SessionResponse;
  readonly token: string;
  readonly absoluteExpiresAt: Date;
}

/** A web login carries a cookie; a token login returns its tokens in the body instead. */
export type NewSession =
  CookieSession | { readonly body: SessionResponse; readonly token?: undefined };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly opaque: OpaqueServerService,
    private readonly sessions: SessionService,
    private readonly loginStates: LoginStateStore,
    private readonly throttle: ThrottleService,
    private readonly events: SecurityEventsService,
    private readonly proofs: ProofService,
    private readonly maintenance: MaintenanceService,
  ) {}

  /**
   * INV-20: an account is created only with an unused, unexpired setup token from the host, one
   * token per account. The token is 256 random bits, so it is looked up first and only a wrong one
   * is counted: nobody without a token can use up the attempts of someone who has one, and at most
   * ten wrong ones an hour are answered and recorded, whoever sends them.
   */
  private async assertBootstrapToken(token: string, client: ClientContext): Promise<void> {
    const row = await this.prisma.bootstrapToken.findUnique({
      where: { tokenHash: sha256(fromBase64url(token)) },
    });
    if (row?.usedAt === null && row.expiresAt > new Date()) return;
    await this.throttle.reserveBootstrapFailure();
    await this.events.record('bootstrap_failed', client);
    throw new ApiException('bootstrap_failed');
  }

  /** Said only to someone who holds a valid setup token, never to an anonymous caller. */
  private async assertUsernameFree(username: string): Promise<void> {
    const taken = await this.prisma.account.findUnique({
      where: { usernameNormalized: username },
      select: { id: true },
    });
    if (taken) throw new ApiException('username_taken');
  }

  async registerStart(body: RegisterStartRequest, client: ClientContext): Promise<string> {
    await this.throttle.assertIpAllowed(client.ip);
    await this.assertBootstrapToken(body.bootstrapToken, client);
    await this.assertUsernameFree(body.username);
    try {
      return this.opaque.createRegistrationResponse(body.username, body.registrationRequest);
    } catch {
      throw new ApiException('invalid_request');
    }
  }

  /**
   * Stores, in one transaction: the OPAQUE record, the key material, the first device (active),
   * its session and the empty vault, and marks the token used.
   */
  async registerFinish(body: RegisterFinishRequest, client: ClientContext): Promise<NewSession> {
    await this.throttle.assertIpAllowed(client.ip);
    await this.assertBootstrapToken(body.bootstrapToken, client);
    await this.assertUsernameFree(body.username);

    const keys = body.keys;
    const akId = fromBase64url(keys.akId);
    const recoveryKeyId = fromBase64url(keys.recoveryKeyId);
    const wrappedAkPassword = fromBase64url(keys.wrappedAkPassword);
    const wrappedAkRecovery = fromBase64url(keys.wrappedAkRecovery);
    const keyset = fromBase64url(keys.keyset);
    const label = body.device.label === undefined ? null : fromBase64url(body.device.label);
    const vkId = fromBase64url(body.vault.vkId);
    if (
      !envelopeHeaderOk(wrappedAkPassword, 0x01, { min: 93, max: 93 }, akId) ||
      !envelopeHeaderOk(wrappedAkRecovery, 0x02, { min: 93, max: 93 }, recoveryKeyId) ||
      !envelopeHeaderOk(keyset, 0x03, { min: 61, max: 16_445 }, akId) ||
      (label !== null && !envelopeHeaderOk(label, 0x08, { min: 61, max: 189 }))
    )
      throw new ApiException('invalid_request');
    // device-proof.md §8, first setup: the client chose both key pairs; the server stores public
    // keys only, and checks that the client holds DSK and AK (op 3, bound to the setup token).
    const devicePublicKey = fromBase64url(body.devicePublicKey);
    const akVerifyKey = fromBase64url(body.akVerifyKey);
    const proven = this.proofs.valid({
      operation: 'register',
      accountId: body.accountId,
      deviceId: body.device.id,
      binding: this.proofs.setupBinding(fromBase64url(body.bootstrapToken)),
      nonce: SETUP_NONCE,
      payload: this.proofs.payload('register', [
        fromBase64url(body.registrationRecord),
        devicePublicKey,
        akVerifyKey,
        wrappedAkPassword,
        wrappedAkRecovery,
        fromBase64url(keys.recoveryVerifier),
        keyset,
        uuidToBytes(body.vault.id),
      ]),
      device: { publicKey: devicePublicKey, signature: fromBase64url(body.proof.device) },
      accountKey: {
        akId,
        akEpoch: keys.akEpoch,
        publicKey: akVerifyKey,
        signature: fromBase64url(body.proof.accountKey),
      },
    });
    if (!proven) throw new ApiException('device_proof_failed');

    const now = new Date();
    try {
      const token = await this.prisma.$transaction(async (tx) => {
        const used = await tx.bootstrapToken.updateMany({
          where: {
            tokenHash: sha256(fromBase64url(body.bootstrapToken)),
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });
        if (used.count !== 1) throw new ApiException('bootstrap_failed');

        await tx.account.create({
          data: { id: body.accountId, usernameNormalized: body.username, createdAt: now },
        });
        await tx.opaqueCredential.create({
          data: {
            accountId: body.accountId,
            registrationRecord: fromBase64url(body.registrationRecord),
            configId: OPAQUE_CONFIG_ID,
            updatedAt: now,
          },
        });
        await tx.accountKeys.create({
          data: {
            accountId: body.accountId,
            kdfProfile: keys.kdfProfile,
            saltPw: fromBase64url(keys.saltPw),
            akId,
            akEpoch: keys.akEpoch,
            wrappedAkPassword,
            recoveryKeyId,
            wrappedAkRecovery,
            recoveryVerifier: fromBase64url(keys.recoveryVerifier),
            keysetVersion: BigInt(keys.keysetVersion),
            keyset,
            akVerifyKey,
            updatedAt: now,
          },
        });
        await tx.device.create({
          data: {
            id: body.device.id,
            accountId: body.accountId,
            platform: body.device.platform,
            status: 'active',
            enrolledVia: 'bootstrap',
            label,
            publicKey: devicePublicKey,
            createdAt: now,
            enrolledAt: now,
            lastSeenAt: now,
          },
        });
        await tx.vault.create({
          data: {
            id: body.vault.id,
            accountId: body.accountId,
            vkId,
            createdAt: now,
            updatedAt: now,
          },
        });
        // As at login: the web gets a cookie, a mobile app bearer tokens (SC-8).
        const session =
          body.device.platform === 'web'
            ? {
                kind: 'cookie' as const,
                cookie: await this.sessions.create(body.accountId, body.device.id, tx, now, true),
              }
            : {
                kind: 'tokens' as const,
                tokens: await this.sessions.createToken(
                  body.accountId,
                  body.device.id,
                  tx,
                  now,
                  true,
                ),
              };
        await this.events.record(
          'bootstrap_used',
          { accountId: body.accountId, deviceId: body.device.id, ...client },
          tx,
        );
        await this.events.record(
          'device_enrolled',
          {
            accountId: body.accountId,
            deviceId: body.device.id,
            ...client,
            details: { enrolledDeviceId: body.device.id, via: 'bootstrap' },
          },
          tx,
        );
        return session;
      });
      const response: SessionResponse = {
        accountId: body.accountId,
        device: { id: body.device.id, status: 'active' },
        proven: true,
      };
      if (token.kind === 'cookie') return { body: response, ...token.cookie };
      return { body: { ...response, tokens: token.tokens } };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        // Two registrations of one username at the same moment: the other one won.
        await this.assertUsernameFree(body.username);
        // Otherwise a client-chosen id already exists (an account, device or vault): a bad request.
        throw new ApiException('invalid_request');
      }
      throw error;
    }
  }

  async loginStart(body: LoginStartRequest, client: ClientContext): Promise<LoginStartResponse> {
    await this.throttle.assertIpAllowed(client.ip);
    await this.throttle.assertLoginAllowed(body.username);
    const account = await this.prisma.account.findUnique({
      where: { usernameNormalized: body.username },
      select: { id: true, opaqueCredential: { select: { registrationRecord: true } } },
    });
    const record = account?.opaqueCredential
      ? Buffer.from(account.opaqueCredential.registrationRecord).toString('base64url')
      : null;
    let started: { serverLoginState: string; loginResponse: string };
    try {
      started = this.opaque.startLogin(body.username, record, body.startLoginRequest);
    } catch {
      throw new ApiException('invalid_request');
    }
    const { loginId, challenge } = await this.loginStates.put({
      serverLoginState: started.serverLoginState,
      loginSubject: loginSubject(body.username),
      accountId: account?.opaqueCredential ? account.id : null,
      deviceId: body.deviceId,
      platform: body.platform,
    });
    return { loginId, loginResponse: started.loginResponse, challenge: toBase64url(challenge) };
  }

  async loginFinish(body: LoginFinishRequest, client: ClientContext): Promise<NewSession> {
    await this.throttle.assertIpAllowed(client.ip);
    // Consumed before anything else, so a replayed loginId always fails (INV-23).
    const pending = await this.loginStates.consume(body.loginId);
    // A step-up state is bound to its session and can never create a new one; a reopening
    // state can only create a reopen session.
    if (!pending || pending.sessionId !== undefined || pending.reopenCodeId !== undefined)
      throw new ApiException('login_failed');
    // Counted before OPAQUE runs (R3): parallel finishes cannot all be evaluated.
    await this.throttle.reserveLoginAttempt(pending.loginSubject);
    const verified = this.opaque.finishLogin(pending.serverLoginState, body.finishLoginRequest);
    if (!verified || pending.accountId === null) {
      await this.events.record('login_failed', { accountId: pending.accountId, ...client });
      throw new ApiException('login_failed');
    }
    const accountId = pending.accountId;
    await this.throttle.resetLogin(pending.loginSubject);
    // Only now, to someone who knows the password: a restored account that waits for its reopening,
    // or one the operator turned off, gets no session (creating one checks it again).
    await this.maintenance.assertAccountOpen(accountId);

    const known = pending.deviceId
      ? await this.prisma.device.findFirst({ where: { id: pending.deviceId, accountId } })
      : null;
    if (known?.status === 'revoked') {
      await this.events.record('login_failed', { accountId, deviceId: known.id, ...client });
      throw new ApiException('device_revoked');
    }
    // A device id belongs to one platform; a web device cannot log in as an extension.
    if (known && known.platform !== pending.platform) throw new ApiException('invalid_request');
    // device-proof.md §5: an active device's session is proven only by its key. Without a proof
    // the password gives a pre-proof session and changes nothing else of the device (R2).
    let proven = false;
    if (known?.status === 'active' && body.deviceProof !== undefined) {
      const ok =
        known.publicKey !== null &&
        this.proofs.valid({
          operation: 'login',
          accountId,
          deviceId: known.id,
          binding: this.proofs.loginBinding(fromBase64url(body.loginId)),
          nonce: pending.challenge,
          payload: this.proofs.payload('login', [fromBase64url(body.finishLoginRequest)]),
          device: { publicKey: known.publicKey, signature: fromBase64url(body.deviceProof) },
        });
      if (!ok) {
        await this.events.record('device_proof_failed', {
          accountId,
          deviceId: known.id,
          ...client,
          details: { operation: 'login' },
        });
        throw new ApiException('device_proof_failed');
      }
      proven = true;
    }
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      // An unknown device becomes a pending record that can do nothing but enroll (§4 step 4).
      const device =
        known ??
        (await tx.device.create({
          data: {
            id: randomUUID(),
            accountId,
            platform: pending.platform,
            status: 'pending',
            createdAt: now,
            lastSeenAt: now,
          },
        }));
      // One client installation is one device: a new login ends that device's older sessions,
      // so a client that signs in again leaves nothing usable behind, and neither does anyone
      // who copied an older cookie or token from it. Recovery sessions are separate. An active
      // device's unproven login ends nothing (device-proof.md §5): the password alone cannot sign
      // the genuine device out. A pending device has no key to prove.
      if (known && (known.status !== 'active' || proven))
        await tx.session.updateMany({
          where: { deviceId: known.id, kind: { in: ['cookie', 'token'] }, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'superseded' },
        });
      const cookie =
        pending.platform === 'web'
          ? await this.sessions.create(accountId, device.id, tx, now, proven)
          : undefined;
      const tokens = cookie
        ? undefined
        : await this.sessions.createToken(accountId, device.id, tx, now, proven);
      await this.events.record(
        'login_succeeded',
        {
          accountId,
          deviceId: device.id,
          ...client,
          details: { newDevice: known === null, proven },
        },
        tx,
      );
      return { device, cookie, tokens };
    });
    const response = {
      accountId,
      device: { id: result.device.id, status: result.device.status },
      proven,
    };
    if (result.cookie) return { body: response, ...result.cookie };
    if (!result.tokens) throw new ApiException('internal_error');
    return { body: { ...response, tokens: result.tokens } };
  }

  /**
   * Step-up (authentication.md §5, INV-14): OPAQUE again for the session's own account. The
   * login state is bound to this session and consumed once, like a login (INV-23).
   */
  async reauthStart(
    session: AuthenticatedSession,
    body: ReauthStartRequest,
    client: ClientContext,
  ) {
    await this.throttle.assertIpAllowed(client.ip);
    const account = await this.prisma.account.findUniqueOrThrow({
      where: { id: session.accountId },
      select: {
        usernameNormalized: true,
        opaqueCredential: { select: { registrationRecord: true } },
      },
    });
    await this.throttle.assertLoginAllowed(account.usernameNormalized);
    const record = account.opaqueCredential
      ? Buffer.from(account.opaqueCredential.registrationRecord).toString('base64url')
      : null;
    let started: { serverLoginState: string; loginResponse: string };
    try {
      started = this.opaque.startLogin(account.usernameNormalized, record, body.startLoginRequest);
    } catch {
      throw new ApiException('invalid_request');
    }
    const { loginId, challenge } = await this.loginStates.put({
      serverLoginState: started.serverLoginState,
      loginSubject: loginSubject(account.usernameNormalized),
      accountId: session.accountId,
      deviceId: session.deviceId,
      platform: 'web',
      sessionId: session.sessionId,
    });
    // Step-up needs no device proof (the session is already proven); the field is unused.
    return { loginId, loginResponse: started.loginResponse, challenge: toBase64url(challenge) };
  }

  async reauthFinish(
    session: AuthenticatedSession,
    body: LoginFinishRequest,
    client: ClientContext,
  ): Promise<{ authAt: string }> {
    await this.throttle.assertIpAllowed(client.ip);
    const pending = await this.loginStates.consume(body.loginId);
    if (pending?.sessionId !== session.sessionId) throw new ApiException('login_failed');
    await this.throttle.reserveLoginAttempt(pending.loginSubject);
    if (!this.opaque.finishLogin(pending.serverLoginState, body.finishLoginRequest)) {
      await this.events.record('login_failed', {
        accountId: session.accountId,
        deviceId: session.deviceId,
        ...client,
      });
      throw new ApiException('login_failed');
    }
    await this.throttle.resetLogin(pending.loginSubject);
    const authAt = new Date();
    await this.prisma.session.update({ where: { id: session.sessionId }, data: { authAt } });
    return { authAt: authAt.toISOString() };
  }

  /**
   * device-proof.md §5 step 3: a pre-proof session of an active device proves its key (op 2).
   * It becomes proven and the device's other sessions end, as at a proven login. One failure
   * ends this session: the client logs in again.
   */
  async sessionProof(
    session: AuthenticatedSession,
    body: SessionProofRequest,
    client: ClientContext,
  ): Promise<void> {
    if (session.deviceStatus !== 'active' || session.proven) throw new ApiException('forbidden');
    const device = await this.prisma.device.findUniqueOrThrow({ where: { id: session.deviceId } });
    const nonce = fromBase64url(body.nonce);
    const ok =
      device.publicKey !== null &&
      this.proofs.valid({
        operation: 'session_proof',
        accountId: session.accountId,
        deviceId: session.deviceId,
        binding: this.proofs.sessionRef(session.sessionId),
        nonce,
        payload: this.proofs.payload('session_proof', []),
        device: { publicKey: device.publicKey, signature: fromBase64url(body.proof.device) },
      });
    const now = new Date();
    if (!ok) {
      await this.sessions.revoke(session.sessionId, 'proof_failed', now);
      await this.events.record('device_proof_failed', {
        accountId: session.accountId,
        deviceId: session.deviceId,
        ...client,
        details: { operation: 'session_proof' },
      });
      throw new ApiException('device_proof_failed');
    }
    await this.proofs.spend(session.sessionId, 'session_proof', nonce, async (tx) => {
      const marked = await tx.session.updateMany({
        where: { id: session.sessionId, revokedAt: null, provenAt: null },
        data: { provenAt: now },
      });
      if (marked.count !== 1) throw new ApiException('device_proof_failed');
      await tx.session.updateMany({
        where: {
          deviceId: session.deviceId,
          kind: { in: ['cookie', 'token'] },
          revokedAt: null,
          id: { not: session.sessionId },
        },
        data: { revokedAt: now, revokeReason: 'superseded' },
      });
    });
  }

  /**
   * A nonce for one operation (device-proof.md §6). A pre-proof session may ask only for its own
   * session proof; recovery and reopening use their own endpoints.
   */
  async proofNonce(session: AuthenticatedSession, operation: ProofNonceOperation) {
    if (operation === 'recovery_complete' || operation === 'reopen_complete')
      throw new ApiException('forbidden');
    if (!session.proven && operation !== 'session_proof')
      throw new ApiException('device_proof_required');
    if (session.proven && operation === 'session_proof') throw new ApiException('forbidden');
    if (session.deviceStatus !== 'active') throw new ApiException('device_not_enrolled');
    return this.proofs.issue(session, operation);
  }

  async logout(sessionId: string, accountId: string, deviceId: string, client: ClientContext) {
    await this.sessions.revoke(sessionId, 'logout');
    await this.events.record('session_revoked', {
      accountId,
      deviceId,
      ...client,
      details: { sessionId, reason: 'logout' },
    });
  }

  /**
   * Token clients (authentication.md §5). A reused refresh token revokes its family and is
   * recorded; the caller sees the same `unauthenticated` as for an unknown token.
   */
  async refresh(body: RefreshRequest, client: ClientContext): Promise<TokenPair> {
    await this.throttle.assertIpAllowed(client.ip);
    const result = await this.sessions.refresh(body.refreshToken);
    if ('reused' in result) {
      await this.events.record('refresh_reuse', {
        accountId: result.reused.accountId,
        deviceId: result.reused.deviceId,
        ...client,
        details: { sessionId: result.reused.sessionId },
      });
      throw new ApiException('unauthenticated');
    }
    return result.tokens;
  }
}
