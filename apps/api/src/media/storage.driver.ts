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
/** A courier's photo: small enough for a phone camera roll export, big enough for a face. */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/**
 * Sniffs the first bytes so a renamed file cannot pass as an image: the
 * browser-supplied mime type is a claim, the header is the file.
 */
export function sniffImageMime(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function extensionFor(mimeType: string): string | null {
  return ALLOWED_MIME[mimeType] ?? null;
}
