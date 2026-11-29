// Starts a REAL Redis (redis-memory-server binary) for the test run when the
// binary is available; sets REDIS_URL so the app exercises the Redis path.
// With --runInBand, tests run in this same process and inherit process.env.
// CI provides its own Redis service via REDIS_URL; then nothing is started.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export default async function globalSetup(): Promise<void> {
  if (process.env.REDIS_URL) {
    process.stdout.write(`[jest-global-setup] using provided REDIS_URL ${process.env.REDIS_URL}\n`);
    return;
  }
  try {
    // createRequire: ESM-safe and skips the package's missing type declarations.
    const { RedisMemoryServer } = createRequire(`${process.cwd()}/package.json`)('redis-memory-server');
    const server = await RedisMemoryServer.create();
    const port = await server.getPort();
    process.env.REDIS_URL = `redis://127.0.0.1:${port}`;
    writeFileSync('/tmp/jest-redis-port', String(port));
    // The server process is a child of this one and dies with the run.
    (global as Record<string, unknown>).__REDIS__ = server;
  } catch (err) {
    // No Redis available: the app falls back to in-memory and e2e still runs.
    process.stdout.write(`[jest-global-setup] Redis unavailable, in-memory path used: ${(err as Error).message}\n`);
    delete process.env.REDIS_URL;
  }
}
