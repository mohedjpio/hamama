import { spawn, ChildProcess } from 'node:child_process';
import { openSync } from 'node:fs';
import path from 'node:path';

declare global {
  // eslint-disable-next-line no-var
  var __SERVERS__: ChildProcess[] | undefined;
}

async function waitFor(url: string, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not start: ${url}`);
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const apiDir = path.resolve(process.cwd(), '../api');
  const webDir = process.cwd();

  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    env: {
      ...process.env,
      API_PORT: '3001',
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas',
      JWT_ACCESS_SECRET: 'pw-access-secret-0123456789abcdef0123456789',
      JWT_REFRESH_SECRET: 'pw-refresh-secret-0123456789abcdef012345678',
      BCRYPT_ROUNDS: '4',
    },
    stdio: ['ignore', openSync('/tmp/pw-api.log', 'w'), openSync('/tmp/pw-api.log', 'w')],
  });

  const web = spawn(process.execPath, [path.resolve(webDir, '../../node_modules/next/dist/bin/next'), 'start', '-p', '3100'], {
    cwd: webDir,
    env: { ...process.env, NEXT_PUBLIC_API_URL: 'http://localhost:3001/api/v1' },
    stdio: ['ignore', openSync('/tmp/pw-web.log', 'w'), openSync('/tmp/pw-web.log', 'w')],
  });

  process.on('exit', () => { api.kill(); web.kill(); });

  await waitFor('http://localhost:3001/api/v1/health', 30_000);
  await waitFor('http://localhost:3100', 60_000);

  return async () => { api.kill(); web.kill(); };
}
