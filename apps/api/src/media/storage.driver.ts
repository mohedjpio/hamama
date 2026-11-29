export interface StoredFile {
  url: string;
  bytes: number;
  mimeType: string;
}

export interface StorageDriver {
  readonly name: string;
  store(input: { buffer: Buffer; mimeType: string; originalName: string }): Promise<StoredFile>;
  /** Best-effort delete of a previously stored file. Optional. */
  remove?(url: string): Promise<void>;
}

export const STORAGE_DRIVER = 'STORAGE_DRIVER';

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function extensionFor(mimeType: string): string | null {
  return ALLOWED_MIME[mimeType] ?? null;
}
