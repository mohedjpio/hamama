import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { errors } from '../common/errors';
import { extensionFor, MAX_UPLOAD_BYTES, StorageDriver, StoredFile } from './storage.driver';

/**
 * Dev/test driver: writes into UPLOAD_DIR (default ./uploads) with generated
 * names (no original filenames on disk -> no traversal), jailed to the dir.
 * Production uses CloudinaryDriver. The API serves /uploads statically in
 * dev only.
 */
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
    await mkdir(this.dir, { recursive: true });
    const filename = `${randomUUID()}${ext}`;
    const fullPath = path.join(this.dir, filename);
    if (!path.resolve(fullPath).startsWith(path.resolve(this.dir))) {
      throw errors.badRequest('UPLOAD_PATH_INVALID', 'Invalid storage path');
    }
    await writeFile(fullPath, input.buffer);
    return { url: `/uploads/${filename}`, bytes: input.buffer.length, mimeType: input.mimeType };
  }
}
