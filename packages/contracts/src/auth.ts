import { z } from 'zod';
import { base64urlBytes } from './bytes.js';

/**
 * Account and authentication contracts (api-design.md §Authentication, authentication.md).
 * OPAQUE messages are the canonical unpadded base64url strings `@serenity-kit/opaque` 1.1.0
 * produces; the byte lengths are those of its ristretto255/SHA-512 configuration (D-02).
 */

export const OPAQUE_BYTES = {
  registrationRequest: 32,
  registrationResponse: 64,
  registrationRecord: 192,
  startLoginRequest: 96,
  loginResponse: 320,
  finishLoginRequest: 64,
} as const;

/** Fixed OPAQUE configuration label stored with each record (database-design.md). */
export const OPAQUE_CONFIG_ID = 'serenity-opaque-1.1.0/ristretto255-sha512/memory-constrained';

export const USERNAME_MAX_LENGTH = 64;
const USERNAME_CHARACTERS = /^[\p{L}\p{M}\p{N}._-]+$/u;

/**
 * D-17: NFC, then lowercase. Letters, marks, digits, `.`, `_` and `-`, 1 to 64 code points.
 * Returns undefined for input that cannot be a username. The server accepts only usernames that
 * are already in this form, so the same string always names the same account.
 */
export function normalizeUsername(input: string): string | undefined {
  if (input.length > USERNAME_MAX_LENGTH * 4) return undefined;
  const normalized = input.normalize('NFC').toLowerCase().normalize('NFC');
  const length = normalized.match(/./gsu)?.length ?? 0;
  if (length < 1 || length > USERNAME_MAX_LENGTH || !USERNAME_CHARACTERS.test(normalized))
    return undefined;
  return normalized;
}

export const usernameSchema = z
  .string()
  .min(1)
  .max(USERNAME_MAX_LENGTH * 2)
  .regex(USERNAME_CHARACTERS)
  .refine((value) => normalizeUsername(value) === value, { message: 'not normalized' });

/** Canonical lowercase RFC 9562 text form; identifiers are random version 4 UUIDs. */
export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

/**
 * Platforms that can log in. `web` gets a cookie session; `extension`, `ios` and `android` get
 * bearer tokens (authentication.md §5). The pairing request MAC already codes all four
 * (`PLATFORM_CODES` in @ruvee/crypto).
 */
export const platformSchema = z.enum(['web', 'extension', 'ios', 'android']);
/**
 * Platforms that can create an account or recover one (SC-8): the web app with cookie sessions,
 * and the mobile apps with bearer tokens, as at login. The extension does neither.
 */
export const accountPlatformSchema = z.enum(['web', 'ios', 'android']);
export const devicePlatformSchema = z.enum(['web', 'extension', 'ios', 'android']);
export const deviceStatusSchema = z.enum(['pending', 'active', 'revoked']);

/** A `DEVICE_LABEL` envelope (61 to 189 bytes). */
export const deviceLabelSchema = base64urlBytes({ min: 61, max: 189 });

/**
 * Device proof of possession (docs/security/device-proof.md, D-31 A). Ed25519 public keys and
 * signatures, and the single-use 32-byte server nonces they sign.
 */
export const devicePublicKeySchema = base64urlBytes({ length: 32 });
export const signatureSchema = base64urlBytes({ length: 64 });
export const proofNonceSchema = base64urlBytes({ length: 32 });
/** A `DSK` signature over the operation's `DSI`. */
export const deviceProofSchema = z.strictObject({ device: signatureSchema });
/** A `DSK` signature and an `AVSK` signature over the same operation, for key replacement. */
export const keyProofSchema = z.strictObject({
  device: signatureSchema,
  accountKey: signatureSchema,
});
/** Operations a server nonce can be issued for (device-proof.md §6). */
export const proofNonceOperationSchema = z.enum([
  'session_proof',
  'password_change_v2',
  'secret_key_rotate',
  'recovery_key_rotate',
  'device_revoke',
  'pairing_approve',
  'recovery_complete',
  'reopen_complete',
]);
export type ProofNonceOperation = z.infer<typeof proofNonceOperationSchema>;
export const proofNonceRequestSchema = z.strictObject({ operation: proofNonceOperationSchema });
export type ProofNonceRequest = z.infer<typeof proofNonceRequestSchema>;

export const BOOTSTRAP_TOKEN_BYTES = 32;
export const bootstrapTokenSchema = base64urlBytes({ length: BOOTSTRAP_TOKEN_BYTES });

/** Argon2id profiles a client may store (cryptographic-design §3.2); profile 2 is reserved. */
export const kdfProfileSchema = z.literal(1);

export const U32_MAX = 0xffff_ffff;

export const registerStartRequestSchema = z.strictObject({
  bootstrapToken: bootstrapTokenSchema,
  username: usernameSchema,
  registrationRequest: base64urlBytes({ length: OPAQUE_BYTES.registrationRequest }),
});
export type RegisterStartRequest = z.infer<typeof registerStartRequestSchema>;

export const registerStartResponseSchema = z.strictObject({
  registrationResponse: base64urlBytes({ length: OPAQUE_BYTES.registrationResponse }),
});
export type RegisterStartResponse = z.infer<typeof registerStartResponseSchema>;

export const accountKeyMaterialSchema = z.strictObject({
  kdfProfile: kdfProfileSchema,
  saltPw: base64urlBytes({ length: 16 }),
  akId: base64urlBytes({ length: 16 }),
  akEpoch: z.int().min(0).max(U32_MAX),
  wrappedAkPassword: base64urlBytes({ length: 93 }),
  recoveryKeyId: base64urlBytes({ length: 16 }),
  wrappedAkRecovery: base64urlBytes({ length: 93 }),
  recoveryVerifier: base64urlBytes({ length: 32 }),
  keysetVersion: z.int().min(0).max(U32_MAX),
  keyset: base64urlBytes({ min: 61, max: 16_445 }),
});
export type AccountKeyMaterial = z.infer<typeof accountKeyMaterialSchema>;

/**
 * Creates the account, its key material, the first device, its session and the empty vault in
 * one transaction. The vault is created here because the keyset already names it.
 */
export const registerFinishRequestSchema = z.strictObject({
  bootstrapToken: bootstrapTokenSchema,
  username: usernameSchema,
  registrationRecord: base64urlBytes({ length: OPAQUE_BYTES.registrationRecord }),
  accountId: uuidSchema,
  device: z.strictObject({
    id: uuidSchema,
    platform: accountPlatformSchema,
    label: deviceLabelSchema.optional(),
  }),
  keys: accountKeyMaterialSchema,
  vault: z.strictObject({ id: uuidSchema, vkId: base64urlBytes({ length: 16 }) }),
  /** `DPK` of this first device and `AVPK` of the account (device-proof.md §8). */
  devicePublicKey: devicePublicKeySchema,
  akVerifyKey: devicePublicKeySchema,
  /** Op 3, bound to the setup token: possession of `DSK` and of `AK`. */
  proof: keyProofSchema,
});
export type RegisterFinishRequest = z.infer<typeof registerFinishRequestSchema>;

export const LOGIN_ID_BYTES = 16;
export const loginIdSchema = base64urlBytes({ length: LOGIN_ID_BYTES });

export const loginStartRequestSchema = z.strictObject({
  username: usernameSchema,
  startLoginRequest: base64urlBytes({ length: OPAQUE_BYTES.startLoginRequest }),
  deviceId: uuidSchema.optional(),
  platform: platformSchema,
});
export type LoginStartRequest = z.infer<typeof loginStartRequestSchema>;

export const loginStartResponseSchema = z.strictObject({
  loginId: loginIdSchema,
  loginResponse: base64urlBytes({ length: OPAQUE_BYTES.loginResponse }),
  /** The nonce an enrolled device signs at finish (device-proof.md §5). */
  challenge: proofNonceSchema,
});
export type LoginStartResponse = z.infer<typeof loginStartResponseSchema>;

export const loginFinishRequestSchema = z.strictObject({
  loginId: loginIdSchema,
  finishLoginRequest: base64urlBytes({ length: OPAQUE_BYTES.finishLoginRequest }),
  /** An enrolled device's `DSK` signature (op 1, or 10 when reopening); absent otherwise. */
  deviceProof: signatureSchema.optional(),
});
export type LoginFinishRequest = z.infer<typeof loginFinishRequestSchema>;

/** Returned with the `Set-Cookie` header of a new web session. */
/** 32 random bytes in base64url; the server stores only `SHA-256` (INV-13). */
export const tokenTextSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** A token client's credentials: a 10-minute access token and a rotating refresh token (D-08). */
export const tokenPairSchema = z.strictObject({
  accessToken: tokenTextSchema,
  refreshToken: tokenTextSchema,
  accessExpiresAt: z.iso.datetime({ offset: false }),
});
export type TokenPair = z.infer<typeof tokenPairSchema>;

export const sessionResponseSchema = z.strictObject({
  accountId: uuidSchema,
  device: z.strictObject({ id: uuidSchema, status: deviceStatusSchema }),
  /**
   * Whether this session proved the device's key. An active device's unproven session is a
   * pre-proof session (device-proof.md §5) until `POST /auth/session-proof`.
   */
  proven: z.boolean(),
  /** Present only for token platforms; the web gets a cookie instead. */
  tokens: tokenPairSchema.optional(),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/** `POST /auth/refresh`: exchanges a refresh token once; a reused one ends the session. */
export const refreshRequestSchema = z.strictObject({ refreshToken: tokenTextSchema });
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

const timestamp = z.iso.datetime({ offset: false });

export const accountResponseSchema = z.strictObject({
  accountId: uuidSchema,
  username: usernameSchema,
  createdAt: timestamp,
  passwordChangedAt: timestamp,
  /** When the Recovery Kit was last used (recovery started), so every device can say so. */
  lastRecoveryAt: timestamp.nullable(),
  /**
   * The latest server restore (backup-restore.md §3.6 rule 6), for wording only: a server can
   * invent or omit it, so clients never treat it as proof of anything.
   */
  lastRestore: z.strictObject({ restoredAt: timestamp, restoreId: uuidSchema }).nullable(),
});
export type AccountResponse = z.infer<typeof accountResponseSchema>;

/** `GET /account/keys`. The recovery wrap and verifier are never returned here. */
export const accountKeysResponseSchema = z.strictObject({
  kdfProfile: kdfProfileSchema,
  saltPw: base64urlBytes({ length: 16 }),
  akId: base64urlBytes({ length: 16 }),
  akEpoch: z.int().min(0).max(U32_MAX),
  wrappedAkPassword: base64urlBytes({ length: 93 }),
  keysetVersion: z.int().min(0).max(U32_MAX),
  keyset: base64urlBytes({ min: 61, max: 16_445 }),
  rowVersion: z.int().min(1),
});
export type AccountKeysResponse = z.infer<typeof accountKeysResponseSchema>;

export const deviceSchema = z.strictObject({
  id: uuidSchema,
  platform: devicePlatformSchema,
  status: deviceStatusSchema,
  enrolledVia: z.enum(['bootstrap', 'pairing', 'recovery']).nullable(),
  label: deviceLabelSchema.nullable(),
  createdAt: timestamp,
  enrolledAt: timestamp.nullable(),
  lastSeenAt: timestamp.nullable(),
  revokedAt: timestamp.nullable(),
});
export type Device = z.infer<typeof deviceSchema>;

/** `GET /devices/current`: the device, and what this session has proved (device-proof.md §5). */
export const currentDeviceResponseSchema = deviceSchema.extend({
  sessionProven: z.boolean(),
  hasDeviceKey: z.boolean(),
  /** Whether the account has an `AVPK`; one from before D-31 has none and must migrate (§9). */
  accountHasVerifyKey: z.boolean(),
});
export type CurrentDeviceResponse = z.infer<typeof currentDeviceResponseSchema>;

const nonceTimestamp = z.iso.datetime({ offset: false });
export const proofNonceResponseSchema = z.strictObject({
  nonce: proofNonceSchema,
  /** `session_ref`, the binding of every proof made with this session (§4). */
  sessionRef: base64urlBytes({ length: 32 }),
  expiresAt: nonceTimestamp,
});
export type ProofNonceResponse = z.infer<typeof proofNonceResponseSchema>;

/** `POST /auth/session-proof`: a pre-proof session proves the device key (op 2). */
export const sessionProofRequestSchema = z.strictObject({
  nonce: proofNonceSchema,
  proof: deviceProofSchema,
});
export type SessionProofRequest = z.infer<typeof sessionProofRequestSchema>;

export const devicesResponseSchema = z.strictObject({ devices: z.array(deviceSchema).max(1000) });
export type DevicesResponse = z.infer<typeof devicesResponseSchema>;

/** Session cookie names. `__Host-` needs `Secure`, so loopback HTTP development uses the other. */
export const SESSION_COOKIE_SECURE = '__Host-ruvee_session';
export const SESSION_COOKIE_INSECURE_DEV = 'ruvee_session';

/** CSRF header required on every state-changing cookie request (authentication.md §6). */
export const CSRF_HEADER = 'x-ruvee-request';
export const CSRF_HEADER_VALUE = '1';

/** `POST /auth/reauth/start`: OPAQUE for the session's own account (step-up, INV-14). */
export const reauthStartRequestSchema = z.strictObject({
  startLoginRequest: base64urlBytes({ length: OPAQUE_BYTES.startLoginRequest }),
});
export type ReauthStartRequest = z.infer<typeof reauthStartRequestSchema>;

export const reauthFinishResponseSchema = z.strictObject({ authAt: timestamp });
export type ReauthFinishResponse = z.infer<typeof reauthFinishResponseSchema>;

export const sessionInfoSchema = z.strictObject({
  id: uuidSchema,
  deviceId: uuidSchema,
  kind: z.enum(['cookie', 'token', 'recovery']),
  current: z.boolean(),
  createdAt: timestamp,
  lastUsedAt: timestamp,
  idleExpiresAt: timestamp,
  absoluteExpiresAt: timestamp,
});
export const sessionsResponseSchema = z.strictObject({
  sessions: z.array(sessionInfoSchema).max(1000),
});
export type SessionsResponse = z.infer<typeof sessionsResponseSchema>;

/** device-enrollment §6 step 3: retired, or lost or possibly compromised. */
export const revokeDeviceRequestSchema = z.strictObject({
  reason: z.enum(['retired', 'lost']),
  nonce: proofNonceSchema,
  proof: deviceProofSchema,
});
export type RevokeDeviceRequest = z.infer<typeof revokeDeviceRequestSchema>;

/**
 * authentication.md §9: the new OPAQUE record and password wrap replace the old ones at once.
 * Format 2 (follow-up review F-4): `keysetVersion` names the keyset whose `SK` the client derived
 * the new wrap with, and is signed as op 12 (`password_change_v2`); the server applies the change
 * only while that is still the account's keyset version. A body without it is refused.
 */
export const passwordChangeFinishRequestSchema = z.strictObject({
  registrationRecord: base64urlBytes({ length: OPAQUE_BYTES.registrationRecord }),
  kdfProfile: kdfProfileSchema,
  saltPw: base64urlBytes({ length: 16 }),
  wrappedAkPassword: base64urlBytes({ length: 93 }),
  expectedRowVersion: z.int().min(1),
  keysetVersion: z.int().min(0).max(U32_MAX),
  nonce: proofNonceSchema,
  proof: keyProofSchema,
});
export type PasswordChangeFinishRequest = z.infer<typeof passwordChangeFinishRequestSchema>;

/**
 * cryptographic-design §6.2: a new `SK` inside the next keyset version, and the password wrap
 * under `AUK'` derived with it. The OPAQUE record and the Recovery Key wrap are unchanged.
 */
export const secretKeyRotateRequestSchema = z.strictObject({
  keysetVersion: z.int().min(1).max(U32_MAX),
  keyset: base64urlBytes({ min: 61, max: 16_445 }),
  kdfProfile: kdfProfileSchema,
  saltPw: base64urlBytes({ length: 16 }),
  wrappedAkPassword: base64urlBytes({ length: 93 }),
  expectedRowVersion: z.int().min(1),
  nonce: proofNonceSchema,
  proof: keyProofSchema,
});
export type SecretKeyRotateRequest = z.infer<typeof secretKeyRotateRequestSchema>;

/** account-recovery.md §5: a new Recovery Key replaces the wrap and the verifier at once. */
export const recoveryKeyRotateRequestSchema = z.strictObject({
  recoveryKeyId: base64urlBytes({ length: 16 }),
  wrappedAkRecovery: base64urlBytes({ length: 93 }),
  recoveryVerifier: base64urlBytes({ length: 32 }),
  expectedRowVersion: z.int().min(1),
  nonce: proofNonceSchema,
  proof: keyProofSchema,
});
export type RecoveryKeyRotateRequest = z.infer<typeof recoveryKeyRotateRequestSchema>;

/** database-design.md `security_events`; the details are the allow-listed fields only (INV-12). */
export const SECURITY_EVENT_TYPES = [
  'login_succeeded',
  'login_failed',
  'session_revoked',
  'refresh_reuse',
  'password_changed',
  'recovery_started',
  'recovery_failed',
  'recovery_completed',
  'recovery_key_rotated',
  'secret_key_rotated',
  'device_pairing_requested',
  'device_enrolled',
  'device_revoked',
  'pairing_mac_failed',
  'vault_reset',
  'bootstrap_used',
  'bootstrap_failed',
  'integrity_warning_reported',
  'server_restored',
  'restore_review_completed',
  'reopen_code_issued',
  'reopen_started',
  'reopen_failed',
  'restore_reopened',
  'device_proof_failed',
  'account_disabled',
  'account_enabled',
] as const;
export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

/** `<created_at ms>.<event id>`: keyset pagination, newest first. Not a secret. */
const EVENTS_CURSOR = /^[0-9]{1,15}\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const securityEventsQuerySchema = z.strictObject({
  cursor: z.string().regex(EVENTS_CURSOR).optional(),
});
export type SecurityEventsQuery = z.infer<typeof securityEventsQuerySchema>;

export const securityEventSchema = z.strictObject({
  id: uuidSchema,
  type: z.enum(SECURITY_EVENT_TYPES),
  deviceId: uuidSchema.nullable(),
  ip: z.string().max(64).nullable(),
  userAgent: z.string().max(256).nullable(),
  details: z.record(z.string().max(64), z.union([z.string().max(64), z.boolean()])),
  createdAt: timestamp,
});
export const securityEventsResponseSchema = z.strictObject({
  events: z.array(securityEventSchema).max(50),
  nextCursor: z.string().regex(EVENTS_CURSOR).nullable(),
});
export type SecurityEventsResponse = z.infer<typeof securityEventsResponseSchema>;
