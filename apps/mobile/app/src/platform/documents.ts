import { NativeModules } from 'react-native';

interface NativeDocuments {
  save(fileName: string, mimeType: string, text: string): Promise<boolean>;
  open(): Promise<string | null>;
}

const native = NativeModules.RuveeDocuments as NativeDocuments | undefined;

/**
 * The system file dialog (android/.../platform/DocumentsModule.kt, Storage Access Framework):
 * the user picks the place; the app gets that one document and no storage permission.
 */
export const documents = {
  /** True once written; false if the user backed out. */
  async save(fileName: string, mimeType: string, text: string): Promise<boolean> {
    if (!native) throw new Error('documents unavailable');
    return native.save(fileName, mimeType, text);
  },
  async open(): Promise<string | null> {
    if (!native) throw new Error('documents unavailable');
    return native.open();
  },
};
