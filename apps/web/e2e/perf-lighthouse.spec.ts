import { test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const API = 'http://localhost:3001/api/v1';
const CHROME = process.env.CHROME_PATH ?? '';

test('lighthouse on landing, login and a public menu (only with LH=1)', async ({ request }) => {
  test.skip(process.env.LH !== '1', 'perf run only');
  test.setTimeout(115000);
  const email = `pw-lh-${Date.now()}@test.com`;
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'LH' } });
  const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  const headers = { authorization: `Bearer ${login.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم القياس ${Date.now()}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  for (let i = 0; i < 8; i++) await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: `طبق ${i}`, basePrice: 40 + i } });
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  const results: Record<string, unknown> = {};
  for (const [name, path] of [['landing', '/'], ['login', '/login'], ['public-menu', `/m/${rest.slug}`]]) {
    const r = spawnSync('/tmp/lh/node_modules/.bin/lighthouse', [`http://localhost:3100${path}`, '--output=json', '--quiet', '--only-categories=performance,accessibility,best-practices',
      `--chrome-flags=--headless=new --no-sandbox`, '--max-wait-for-load=20000'], { env: { ...process.env, CHROME_PATH: CHROME }, encoding: 'utf8', maxBuffer: 50_000_000, timeout: 38000 });
    try {
      const j = JSON.parse(r.stdout);
      const a = j.audits;
      results[name] = {
        perf: Math.round(j.categories.performance.score * 100), a11y: Math.round(j.categories.accessibility.score * 100), bp: Math.round(j.categories['best-practices'].score * 100),
        FCP: a['first-contentful-paint'].displayValue, LCP: a['largest-contentful-paint'].displayValue, TBT: a['total-blocking-time'].displayValue,
        CLS: a['cumulative-layout-shift'].displayValue, SI: a['speed-index'].displayValue,
        failedA11y: Object.values(j.audits).filter((x: any) => x.score === 0 && j.categories.accessibility.auditRefs.some((ref: any) => ref.id === x.id)).map((x: any) => x.id),
      };
    } catch { results[name] = { error: (r.stderr || '').slice(0, 300), status: r.status }; }
  }
  writeFileSync('/tmp/lh-results.json', JSON.stringify(results, null, 1));
});
