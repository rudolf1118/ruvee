import { useEffect, useState } from 'react';
import { AppState, NativeModules } from 'react-native';

export interface AutofillStatus {
  readonly supported: boolean;
  /** Ruvee is the device's autofill service. */
  readonly enabled: boolean;
}

interface NativeAutofill {
  status(): Promise<AutofillStatus>;
  openSettings(): Promise<boolean>;
  disable(): Promise<boolean>;
  pendingSave(): Promise<{ username: string; password: string } | null>;
  complete(username: string | null, password: string | null): void;
  close(): void;
}

const native = NativeModules.RuveeAutofill as NativeAutofill | undefined;
const UNSUPPORTED: AutofillStatus = { supported: false, enabled: false };

/**
 * Android Autofill through `RuveeAutofill` (android/.../autofill): the service answers every
 * request with "Unlock Ruvee to fill", and the autofill screen (src/autofill) returns one login.
 */
export const autofill = {
  async status(): Promise<AutofillStatus> {
    return native ? native.status().catch(() => UNSUPPORTED) : UNSUPPORTED;
  },
  openSettings: () => native?.openSettings() ?? Promise.resolve(false),
  disable: () => native?.disable() ?? Promise.resolve(false),
  /** In save mode, what the user typed in the other app. */
  pendingSave(): Promise<{ username: string; password: string } | null> {
    return native ? native.pendingSave() : Promise.resolve(null);
  },
  complete(username: string | null, password: string | null) {
    native?.complete(username, password);
  },
  close() {
    native?.close();
  },
};

/** The status, read again whenever the app comes back to the front (after the system dialog). */
export function useAutofillStatus(): [AutofillStatus, () => void] {
  const [status, setStatus] = useState<AutofillStatus>(UNSUPPORTED);
  const refresh = () => {
    void autofill.status().then(setStatus);
  };
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, []);
  return [status, refresh];
}
