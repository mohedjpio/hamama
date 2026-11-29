import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { errors } from '../common/errors';
import { extensionFor, MAX_UPLOAD_BYTES, StorageDriver, StoredFile } from './storage.driver';

/**
 * Dev/test driver: writes into UPLOAD_DIR (default ./uploads) with generated
 * names (no original filenames on disk -> no traversal), jailed to the dir.
 * Production uses CloudinaryDriver. The API serves /uploads statically in
 * dev only.
 */
/** Magic-byte check per container format. */
export function sniffImage(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === '.jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === '.webp') return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local';
  constructor(private readonly dir: string) {}

  async store(input: { buffer: Buffer; mimeType: string; originalName: string }): Promise<StoredFile> {
    if (input.buffer.length === 0) {
      throw errors.badRequest('UPLOAD_EMPTY', 'The uploaded file is empty');
    }
    if (input.buffer.length > MAX_UPLOAD_BYTES) {
      throw errors.badRequest('UPLOAD_TOO_LARGE', 'Maximum file size is 5 MB');
    }
    const ext = extensionFor(input.mimeType);
    if (!ext) {
      throw errors.badRequest('UPLOAD_TYPE_INVALID', 'Only JPEG, PNG and WebP images are accepted');
    }
    // Content sniffing: the multipart mimetype is client-supplied, so verify
    // the magic bytes match a real image before anything hits disk.
    if (!sniffImage(input.buffer, ext)) {
      throw errors.badRequest('UPLOAD_CONTENT_INVALID', 'The file content is not a valid image');
    }
    await mkdir(this.dir, { recursive: true });
    const filename = `${randomUUID()}${ext}`;
    const fullPath = path.join(this.dir, filename);
    if (!path.resolve(fullPath).startsWith(path.resolve(this.dir))) {
      throw errors.badRequest('UPLOAD_PATH_INVALID', 'Invalid storage path');
    }
    await writeFile(fullPath, input.buffer);
    return { url: `/uploads/${filename}`, bytes: input.buffer.length, mimeType: input.mimeType };
  }

  async remove(url: string): Promise<void> {
    // Accept only the flat /uploads/<uuid>.<ext> shape this driver produces.
    const filename = path.basename(url);
    const fullPath = path.join(this.dir, filename);
    if (!path.resolve(fullPath).startsWith(path.resolve(this.dir))) return;
    await unlink(fullPath).catch(() => undefined);
  }
}
