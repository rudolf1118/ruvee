import type { TokenPair } from '@ruvee/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi, type Transport } from './api.js';

/**
 * SC-8: a mobile app's recovery session is a bearer token. The transport receives it, sends it
 * only to the recovery endpoints, and never mixes it with the normal session's token.
 */

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const DEVICE = '22222222-2222-4222-8222-222222222222';
const RECOVERY_TOKEN = 'R'.repeat(43);
const TOKENS: TokenPair = {
  accessToken: 'A'.repeat(43),
  refreshToken: 'B'.repeat(43),
  accessExpiresAt: '2026-01-01T00:00:00.000Z',
};

function respond(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function transport() {
  let recovery: string | null = null;
  const received: TokenPair[] = [];
  const t: Transport = {
    baseUrl: 'https://vault.example/api/v1',
    credentials: 'omit',
    authorization: () => Promise.resolve(`Bearer ${TOKENS.accessToken}`),
    onTokens: (tokens) => {
      received.push(tokens);
      return Promise.resolve();
    },
    onRecoveryToken: (token) => {
      recovery = token;
      return Promise.resolve();
    },
    recoveryAuthorization: () =>
      Promise.resolve(recovery === null ? undefined : `Bearer ${recovery}`),
  };
  return { t, received, recovery: () => recovery };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('recovery tokens in the transport (SC-8)', () => {
  it('keeps the recovery token from the engine and sends it only to recovery endpoints', async () => {
    const calls: { url: string; authorization: string | undefined }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        const headers = init.headers as Record<string, string>;
        calls.push({ url, authorization: headers.Authorization });
        if (url.endsWith('/recovery/start'))
          return Promise.resolve(
            respond({
              accountId: ACCOUNT,
              deviceId: DEVICE,
              expiresAt: '2026-01-01T00:15:00.000Z',
              recoveryToken: RECOVERY_TOKEN,
            }),
          );
        if (url.endsWith('/recovery/complete'))
          return Promise.resolve(
            respond({
              accountId: ACCOUNT,
              device: { id: DEVICE, status: 'active' },
              proven: true,
              tokens: TOKENS,
            }),
          );
        return Promise.resolve(
          respond({ nonce: 'N'.repeat(43), expiresAt: '2026-01-01T00:05:00.000Z' }),
        );
      }),
    );
    const { t, received, recovery } = transport();
    const api = createApi(t);

    const started = await api.recoveryStart({
      username: 'someone',
      recoveryAuthKey: 'K'.repeat(43),
      device: { id: DEVICE, platform: 'android' },
    });
    expect(started).not.toHaveProperty('recoveryToken');
    expect(recovery()).toBe(RECOVERY_TOKEN);

    await api.recoveryProofNonce().catch(() => undefined);
    await api.proofNonce('password_change_v2').catch(() => undefined);
    expect(calls[1]).toEqual({
      url: 'https://vault.example/api/v1/recovery/proof-nonce',
      authorization: `Bearer ${RECOVERY_TOKEN}`,
    });
    expect(calls[2]?.authorization).toBe(`Bearer ${TOKENS.accessToken}`);

    await api.recoveryComplete({} as never);
    expect(recovery()).toBeNull();
    expect(received).toEqual([TOKENS]);
  });
});
