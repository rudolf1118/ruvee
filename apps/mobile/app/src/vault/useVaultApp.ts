import { useEffect, useSyncExternalStore } from 'react';
import { controller, type Snapshot } from './controller';

export {
  AUTO_LOCK_CHOICES,
  UiError,
  type AutoLockMinutes,
  type LockReason,
  type Screen,
} from './controller';

/** The vault state for a component, and the controller's actions. */
export function useVaultApp(): VaultApp {
  useEffect(() => {
    controller.start();
  }, []);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return { ...snapshot, actions: controller };
}

export type VaultApp = Snapshot & { readonly actions: typeof controller };
