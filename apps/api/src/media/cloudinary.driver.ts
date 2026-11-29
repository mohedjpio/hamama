import { v2 as cloudinary } from 'cloudinary';
import { errors } from '../common/errors';
import { extensionFor, MAX_UPLOAD_BYTES, StorageDriver, StoredFile } from './storage.driver';

/**
 * Production driver. Credentials come only from env; if they are absent the
 * module wires the local driver instead and this class is never constructed.
 * NOT live-tested in the build sandbox (no credentials) - see PROGRESS.md.
 */
export class CloudinaryDriver implements StorageDriver {
  readonly name = 'cloudinary';

  constructor(cloudName: string, apiKey: string, apiSecret: string) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
  }

  async store(input: { buffer: Buffer; mimeType: string; originalName: string }): Promise<StoredFile> {
    if (input.buffer.length > MAX_UPLOAD_BYTES) {
      throw errors.badRequest('UPLOAD_TOO_LARGE', 'Maximum file size is 5 MB');
    }
    if (!extensionFor(input.mimeType)) {
      throw errors.badRequest('UPLOAD_TYPE_INVALID', 'Only JPEG, PNG and WebP images are accepted');
    }
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'menusaas', resource_type: 'image' },
        (error, result) => {
          if (error || !result) return reject(error ?? new Error('cloudinary upload failed'));
          resolve({ url: result.secure_url, bytes: result.bytes, mimeType: input.mimeType });
        },
      );
      stream.end(input.buffer);
    });
  }
}
