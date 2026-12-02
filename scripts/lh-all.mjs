// Lighthouse over the main pages, N runs each. Needs: API on :3001, web on :3100, lighthouse installed at /tmp/lh, DB on :5433.
// Usage: node scripts/lh-all.mjs <out.json> [runs]
import { spawnSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const require = createRequire(new URL('../apps/web/package.json', import.meta.url));
const { Client } = require('pg');
const { chromium } = require('@playwright/test');

const OUT = process.argv[2] ?? '/tmp/lh-all.json';
const RUNS = Number(process.argv[3] ?? 3);
const API = 'http://localhost:3001/api/v1', WEB = process.env.WEB ?? 'http://localhost:3100';
const LH = '/tmp/lh/node_modules/.bin/lighthouse';
const CHROME = process.env.CHROME_PATH ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const j = async (path, opt = {}) => (await fetch(API + path, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers ?? {}) }, body: opt.body ? JSON.stringify(opt.body) : undefined })).json();

async function seed() {
  const email = `lh-${Date.now()}@test.com`;
  await j('/auth/register', { method: 'POST', body: { email, password: 'password123', name: 'LH' } });
  const login = await j('/auth/login', { method: 'POST', body: { email, password: 'password123' } });
  const h = { authorization: `Bearer ${login.accessToken}` };
  const rest = await j('/restaurants', { method: 'POST', headers: h, body: { name: `مطعم القياس ${Date.now()}` } });
  const menu = await j(`/restaurants/${rest.id}/menus`, { method: 'POST', headers: h, body: { name: 'المنيو' } });
  const cat = await j(`/restaurants/${rest.id}/menus/${menu.id}/categories`, { method: 'POST', headers: h, body: { name: 'أطباق' } });
  let pid = '';
  for (let i = 0; i < 8; i++) pid = (await j(`/restaurants/${rest.id}/categories/${cat.id}/products`, { method: 'POST', headers: h, body: { name: `طبق ${i}`, basePrice: 40 + i } })).id;
  await j(`/restaurants/${rest.id}/menus/${menu.id}/publish`, { method: 'POST', headers: h });
  for (let i = 0; i < 4; i++) await j(`/public/menus/${rest.slug}/orders`, { method: 'POST', body: { type: 'PICKUP', customerName: `زبون ${i}`, customerPhone: `0109778100${i}`, items: [{ productId: pid, quantity: 1 }] } });
  const db = new Client({ host: 'localhost', port: 5433, user: 'postgres', password: 'postgres', database: 'menusaas' });
  await db.connect();
  const u = (await db.query('SELECT id FROM "User" WHERE email=$1', [email])).rows[0].id;
  await db.query(`UPDATE "Subscription" SET "planId"=(SELECT id FROM "Plan" WHERE code='pro'), status='ACTIVE', "currentPeriodStart"=now(), "currentPeriodEnd"=now()+interval '30 days' WHERE "restaurantId"=$1`, [rest.id]);
  const role = (await db.query('INSERT INTO "PlatformRole" (id,name) VALUES ($1,$2) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id', [randomUUID(), 'superadmin'])).rows[0].id;
  for (const a of ['restaurants.read', 'restaurants.suspend', 'users.read', 'audit.read', 'coupons.manage', 'admins.manage', 'plans.manage'])
    await db.query('INSERT INTO "PlatformPermission" (id,"roleId",action) VALUES ($1,$2,$3) ON CONFLICT ("roleId",action) DO NOTHING', [randomUUID(), role, a]);
  await db.query('INSERT INTO "PlatformAdmin" ("userId","roleId") VALUES ($1,$2) ON CONFLICT ("userId") DO UPDATE SET "roleId"=EXCLUDED."roleId"', [u, role]);
  await db.end();
  return { login, rest };
}

function summarize(r) {
  const a = r.audits, c = r.categories;
  return { perf: Math.round(c.performance.score * 100), a11y: Math.round(c.accessibility.score * 100), bp: Math.round(c['best-practices'].score * 100),
    FCP: a['first-contentful-paint'].numericValue, LCP: a['largest-contentful-paint'].numericValue, TBT: a['total-blocking-time'].numericValue,
    CLS: a['cumulative-layout-shift'].numericValue, SI: a['speed-index'].numericValue, finalUrl: r.finalDisplayedUrl,
    contrast: (a['color-contrast']?.details?.items || []).slice(0, 8).map((i) => (i.node?.snippet || '').slice(0, 110) + ' | ' + (i.node?.explanation || '').slice(0, 130)),
    failedA11y: Object.values(a).filter((x) => x.score === 0 && c.accessibility.auditRefs.some((f) => f.id === x.id)).map((x) => x.id) };
}

const { login, rest } = await seed();
const dir = '/tmp/lh-prof-' + Date.now();
const ctx = await chromium.launchPersistentContext(dir, { args: ['--no-sandbox'] });
const pg = await ctx.newPage();
await pg.goto(WEB + '/login');
await pg.evaluate(([a, r]) => { localStorage.setItem('accessToken', a); localStorage.setItem('refreshToken', r); }, [login.accessToken, login.refreshToken]);
await ctx.close();
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));

const base = `${WEB}/dashboard/restaurants/${rest.id}`;
const pages = [
  ['landing', WEB + '/', false], ['login', WEB + '/login', false], ['public-menu', `${WEB}/m/${rest.slug}`, false],
  ['dashboard-overview', base + '/overview', true], ['kitchen', base + '/kitchen', true], ['orders', base + '/orders', true],
  ['analytics', base + '/analytics', true], ['billing', base + '/billing', true], ['admin', WEB + '/admin', true],
];
const res = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
for (const [name, url, authed] of pages) {
  if (ONLY && !ONLY.includes(name)) continue;
  res[name] ??= [];
  while (res[name].length < RUNS) {
    const args = [url, '--output=json', '--quiet', '--only-categories=performance,accessibility,best-practices', '--max-wait-for-load=25000'];
    if (authed) args.push('--port=9333', '--disable-storage-reset', '--preset=desktop');
    else args.push('--chrome-flags=--headless=new --no-sandbox');
    const r = spawnSync(LH, args, { env: { ...process.env, CHROME_PATH: CHROME }, encoding: 'utf8', maxBuffer: 80_000_000, timeout: 90000 });
    if (process.env.FULL_DIR) writeFileSync(`${process.env.FULL_DIR}/${name}.json`, r.stdout);
    try { res[name].push(summarize(JSON.parse(r.stdout))); } catch { res[name].push({ error: (r.stderr || 'no output').slice(0, 200) }); }
    writeFileSync(OUT, JSON.stringify(res, null, 1));
    console.log(name, res[name].length, JSON.stringify(res[name].at(-1)).slice(0, 160));
  }
}
chrome.kill();
