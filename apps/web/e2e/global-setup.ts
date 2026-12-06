import { spawn, ChildProcess } from 'node:child_process';
import { openSync, writeFileSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import path from 'node:path';
import { API_DB_MARKER } from './db-env';

declare global {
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

const PAYMOB_PORT = 4199;

/**
 * Mock Paymob for the payment-flow e2e: intention API plus a hosted-checkout
 * page with pay/fail links that bounce the browser back to the merchant
 * redirection_url, exactly like the real unified checkout.
 */
function startMockPaymob(): Promise<Server> {
  let intentionCount = 0;
  const runTag = Date.now().toString(36); // providerRef is unique in the DB, which persists across runs
  let lastReturnUrl = '/';
  const server = createServer((req, res) => {
    if (req.url === '/v1/intention/' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        intentionCount += 1;
        try {
          const parsed = JSON.parse(body);
          if (parsed.redirection_url) lastReturnUrl = parsed.redirection_url;
        } catch { /* ignore */ }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: `int_${runTag}_${intentionCount}`, client_secret: `cs_${intentionCount}` }));
      });
      return;
    }
    if (req.url?.startsWith('/unifiedcheckout/')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html dir="rtl"><body style="font-family:sans-serif;text-align:center;padding:3rem">
        <h1>Mock Paymob Checkout</h1>
        <p><a id="pay-success" href="${lastReturnUrl}?result=success" style="font-size:1.3rem">Complete payment</a></p>
        <p><a id="pay-fail" href="${lastReturnUrl}?result=failed">Fail payment</a></p>
      </body></html>`);
      return;
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) => server.listen(PAYMOB_PORT, '127.0.0.1', () => resolve(server)));
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const apiDir = path.resolve(process.cwd(), '../api');
  const webDir = process.cwd();
  const paymob = await startMockPaymob();
  // One database for the whole run: the API under test and the helper scripts
  // the specs shell out to both read this. It used to default to the dev
  // database in the specs and in this file, independently, so a run could have
  // the API writing one database while the scripts read another.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL must be set to run the web e2e suite: it decides the database the API under test and the helper scripts both use.',
    );
  }
  writeFileSync(API_DB_MARKER, databaseUrl);

  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    env: {
      ...process.env,
      API_PORT: '3001',
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: 'pw-access-secret-0123456789abcdef0123456789',
      JWT_REFRESH_SECRET: 'pw-refresh-secret-0123456789abcdef012345678',
      BCRYPT_ROUNDS: '4',
      WEB_BASE_URL: 'http://localhost:3100',
      PAYMOB_BASE_URL: `http://127.0.0.1:${PAYMOB_PORT}`,
      PAYMOB_API_KEY: 'pw-paymob-api-key',
      PAYMOB_PUBLIC_KEY: 'pw-paymob-public-key',
      PAYMOB_HMAC_SECRET: 'pw-paymob-hmac-secret',
      PAYMOB_INTEGRATION_ID: '12345',
    },
    stdio: ['ignore', openSync('/tmp/pw-api.log', 'w'), openSync('/tmp/pw-api.log', 'w')],
  });

  const web = spawn(process.execPath, [path.resolve(webDir, '../../node_modules/next/dist/bin/next'), 'start', '-p', '3100'], {
    cwd: webDir,
    env: { ...process.env, NEXT_PUBLIC_API_URL: 'http://localhost:3001/api/v1' },
    stdio: ['ignore', openSync('/tmp/pw-web.log', 'w'), openSync('/tmp/pw-web.log', 'w')],
  });

  process.on('exit', () => { api.kill(); web.kill(); paymob.close(); });

  await waitFor('http://localhost:3001/api/v1/health', 30_000);
  await waitFor('http://localhost:3100', 60_000);

  return async () => { api.kill(); web.kill(); paymob.close(); };
}
