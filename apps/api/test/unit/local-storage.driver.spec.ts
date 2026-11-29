import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LocalStorageDriver } from '../../src/media/local-storage.driver';

describe('LocalStorageDriver', () => {
  let dir: string;
  beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'uploads-')); });
  afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

  it('stores a png under a generated name and returns a servable url', async () => {
    const d = new LocalStorageDriver(dir);
    const stored = await d.store({ buffer: Buffer.from([1, 2, 3]), mimeType: 'image/png', originalName: '../../etc/passwd' });
    expect(stored.url).toMatch(/^\/uploads\/[0-9a-f-]+\.png$/);
    const onDisk = await readFile(path.join(dir, stored.url.replace('/uploads/', '')));
    expect(onDisk.equals(Buffer.from([1, 2, 3]))).toBe(true);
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
