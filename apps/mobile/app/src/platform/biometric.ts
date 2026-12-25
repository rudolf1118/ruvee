import { NativeModules } from 'react-native';

export interface BiometricStatus {
  readonly availability: 'available' | 'none_enrolled' | 'unavailable';
  readonly enabled: boolean;
  /** The account the protected password belongs to. */
  readonly username: string | null;
  /** Where the key lives: "strongbox", "tee", "software" or "unknown"; null when off. */
  readonly securityLevel: string | null;
}

export type BiometricFailure = 'cancelled' | 'lockout' | 'invalidated' | 'unavailable' | 'failed';

interface NativeBiometric {
  status(): Promise<BiometricStatus>;
  enable(
    username: string,
    password: string,
    title: string,
    subtitle: string,
    cancel: string,
  ): Promise<boolean>;
  unlock(title: string, subtitle: string, cancel: string): Promise<string>;
  disable(): Promise<boolean>;
}

const native = NativeModules.RuveeBiometric as NativeBiometric | undefined;

export class BiometricError extends Error {
  constructor(readonly reason: BiometricFailure) {
    super(reason);
  }
}

function failure(e: unknown): BiometricError {
  const code = (e as { code?: string } | null)?.code;
  return new BiometricError(
    code === 'cancelled' || code === 'lockout' || code === 'invalidated' || code === 'unavailable'
      ? code
      : 'failed',
  );
}

const OFF: BiometricStatus = {
  availability: 'unavailable',
  enabled: false,
  username: null,
  securityLevel: null,
};

/**
 * Biometric unlock through `RuveeBiometric` (android/.../platform/BiometricModule.kt): the master
 * password behind a Keystore key that needs a strong biometric for every use and dies when the
 * device's biometrics change. docs/mobile/storage-policy.md §Biometric unlock.
 */
export const biometric = {
  async status(): Promise<BiometricStatus> {
    if (!native) return OFF;
    return native.status().catch(() => OFF);
  },
  async enable(username: string, password: string): Promise<void> {
    if (!native) throw new BiometricError('unavailable');
    try {
      await native.enable(
        username,
        password,
        'Turn on biometric unlock',
        'Confirm with your fingerprint or face',
        'Cancel',
      );
    } catch (e) {
      throw failure(e);
    }
  },
  async unlock(): Promise<string> {
    if (!native) throw new BiometricError('unavailable');
    try {
      return await native.unlock('Unlock Ruvee', 'Use your fingerprint or face', 'Use password');
    } catch (e) {
      throw failure(e);
    }
  },
  async disable(): Promise<void> {
    await native?.disable();
  },
};
