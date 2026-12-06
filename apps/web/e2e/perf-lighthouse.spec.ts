import { test, chromium, type APIRequestContext } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const API = 'http://localhost:3001/api/v1';
const CHROME = process.env.CHROME_PATH ?? '';
const LH = '/tmp/lh/node_modules/.bin/lighthouse';
const OUT = process.env.LH_OUT ?? '/tmp/lh-results.json';

function summarize(j: any) {
  const a = j.audits;
  const failed = Object.values(a).filter((x: any) => x.score === 0 && j.categories.accessibility.auditRefs.some((ref: any) => ref.id === x.id)).map((x: any) => x.id);
  const details = Object.fromEntries(['color-contrast', 'aria-hidden-focus', 'landmark-one-main', 'heading-order', 'label-content-name-mismatch', 'bootup-time']
    .filter((id) => a[id])
    .map((id) => [id, (a[id].details?.items ?? []).slice(0, 5).map((it: any) => ((it.node?.snippet ?? it.url ?? '') + ' :: ' + (it.node?.explanation ?? it.totalBytes ?? it.total ?? '')).slice(0, 380))]));
  return {
    perf: Math.round(j.categories.performance.score * 100), a11y: Math.round(j.categories.accessibility.score * 100), bp: Math.round(j.categories['best-practices'].score * 100),
    FCP: a['first-contentful-paint'].displayValue, LCP: a['largest-contentful-paint'].displayValue, TBT: a['total-blocking-time'].displayValue,
    CLS: a['cumulative-layout-shift'].displayValue, SI: a['speed-index'].displayValue, failedA11y: failed, details,
    totalKiB: a['total-byte-weight']?.displayValue, finalUrl: j.finalDisplayedUrl,
  };
}

async function seed(request: APIRequestContext) {
  const email = `pw-lh-${Date.now()}@test.com`;
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'LH' } });
  const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  const headers = { authorization: `Bearer ${login.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم القياس ${Date.now()}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  let pid = '';
  for (let i = 0; i < 8; i++) {
    const p = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: `طبق ${i}`, basePrice: 40 + i } })).json();
    pid = p.id;
  }
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  for (let i = 0; i < 4; i++) await request.post(`${API}/public/menus/${rest.slug}/orders`, { data: { type: 'PICKUP', customerName: `زبون ${i}`, customerPhone: `0109778100${i}`, items: [{ productId: pid, quantity: 1 + i }] } });
  return { login, rest };
}

test('lighthouse: landing + public menu (only with LH=1)', async ({ request }) => {
  test.skip(process.env.LH !== '1' || process.env.LH_DASH === '1', 'perf run only');
  test.setTimeout(118000);
  const { rest } = await seed(request);
  const results: Record<string, unknown> = {};
  for (const [name, path] of [['landing', '/'], ['login', '/login'], ['public-menu', `/m/${rest.slug}`]]) {
    const r = spawnSync(LH, [`http://localhost:3100${path}`, '--output=json', '--quiet', '--only-categories=performance,accessibility,best-practices',
      '--chrome-flags=--headless=new --no-sandbox', '--max-wait-for-load=20000'], { env: { ...process.env, CHROME_PATH: CHROME }, encoding: 'utf8', maxBuffer: 50_000_000, timeout: 38000 });
    try { results[name] = summarize(JSON.parse(r.stdout)); } catch { results[name] = { error: (r.stderr || '').slice(0, 300) }; }
  }
  writeFileSync(OUT, JSON.stringify(results, null, 1));
});

test('lighthouse: logged-in dashboard overview (only with LH=1 LH_DASH=1)', async ({ request }) => {
  test.skip(process.env.LH !== '1' || process.env.LH_DASH !== '1', 'perf run only');
  test.setTimeout(118000);
  const { login, rest } = await seed(request);
  const dir = '/tmp/lh-profile-' + Date.now();
  const url = `http://localhost:3100/dashboard/restaurants/${rest.id}/overview`;
  const seedCtx = await chromium.launchPersistentContext(dir, { args: ['--no-sandbox'] });
  const pg = await seedCtx.newPage();
  await pg.goto('http://localhost:3100/login');
  await pg.evaluate(([a, r]) => { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); }, [login.accessToken, login.refreshToken]);
  await seedCtx.close();
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const results: Record<string, unknown> = {};
  for (const [name, u] of [['dashboard-overview (desktop preset)', url]]) {
    const r = spawnSync(LH, [u, '--port=9333', '--disable-storage-reset', '--preset=desktop', '--output=json', '--quiet', '--only-categories=performance,accessibility,best-practices', '--max-wait-for-load=20000'], { encoding: 'utf8', maxBuffer: 50_000_000, timeout: 95000 });
    try { results[name] = summarize(JSON.parse(r.stdout)); } catch { results[name] = { error: (r.stderr || '').slice(0, 300), status: r.status }; }
  }
  chrome.kill();
  writeFileSync(OUT, JSON.stringify(results, null, 1));
});
