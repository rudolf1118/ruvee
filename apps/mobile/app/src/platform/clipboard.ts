import { NativeModules } from 'react-native';

/** How long a copied value stays on the clipboard: the web app's 30 seconds. */
export const CLIPBOARD_CLEAR_MS = 30_000;

interface NativeClipboard {
  copy(text: string, sensitive: boolean, clearAfterMs: number): void;
  clear(): void;
}

const native = NativeModules.RuveeClipboard as NativeClipboard | undefined;

/**
 * The clipboard through `RuveeClipboard` (android/.../platform/ClipboardModule.kt): values are
 * marked sensitive, so Android 13+ hides them from the clipboard preview and keyboard
 * suggestions, and cleared after 30 seconds by native code, which keeps running when the vault
 * locks or the app leaves the screen.
 */
export const clipboard = {
  copy(text: string, sensitive = true) {
    native?.copy(text, sensitive, CLIPBOARD_CLEAR_MS);
  },
  clear() {
    native?.clear();
  },
};
