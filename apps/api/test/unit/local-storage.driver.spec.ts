import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LocalStorageDriver } from '../../src/media/local-storage.driver';

// Minimal PNG magic bytes: the driver sniffs content, not the declared type.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1]);

describe('LocalStorageDriver', () => {
  let dir: string;
  beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'uploads-')); });
  afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

  it('stores a png under a generated name and returns a servable url', async () => {
    const d = new LocalStorageDriver(dir);
    const stored = await d.store({ buffer: PNG, mimeType: 'image/png', originalName: '../../etc/passwd' });
    expect(stored.url).toMatch(/^\/uploads\/[0-9a-f-]+\.png$/);
    const onDisk = await readFile(path.join(dir, stored.url.replace('/uploads/', '')));
    expect(onDisk.equals(PNG)).toBe(true);
  });

  it('rejects disallowed types, empty and oversize files', async () => {
    const d = new LocalStorageDriver(dir);
    await expect(d.store({ buffer: Buffer.from('x'), mimeType: 'text/html', originalName: 'a.html' }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'UPLOAD_TYPE_INVALID' }) });
    await expect(d.store({ buffer: Buffer.alloc(0), mimeType: 'image/png', originalName: 'a.png' }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'UPLOAD_EMPTY' }) });
    await expect(d.store({ buffer: Buffer.alloc(5 * 1024 * 1024 + 1), mimeType: 'image/png', originalName: 'a.png' }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'UPLOAD_TOO_LARGE' }) });
  });
});
