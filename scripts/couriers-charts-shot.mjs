// Builds a day of courier data through the real API, then screenshots the
// couriers page (phone and desktop) so the charts can be reviewed.
import { chromium } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const API = 'http://localhost:3001/api/v1';
const DB_URL = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas';
const SHOTS = '/tmp/couriers-charts';
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const waitFor = async (url, ms) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('server did not start: ' + url);
};

const api = spawn(process.execPath, ['dist/main.js'], {
  cwd: path.join(root, 'apps/api'),
  env: {
    ...process.env, API_PORT: '3001', DATABASE_URL: DB_URL,
    JWT_ACCESS_SECRET: 'pw-access-secret-0123456789abcdef0123456789',
    JWT_REFRESH_SECRET: 'pw-refresh-secret-0123456789abcdef012345678',
    BCRYPT_ROUNDS: '4', WEB_BASE_URL: 'http://localhost:3100',
  },
  stdio: 'ignore',
});
const web = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', '3100'], {
  cwd: path.join(root, 'apps/web'),
  env: { ...process.env, NEXT_PUBLIC_API_URL: 'http://localhost:3001/api/v1' },
  stdio: 'ignore',
});
process.on('exit', () => { api.kill(); web.kill(); });

const stamp = Date.now().toString(36);
const post = async (url, body, token) => {
  const r = await fetch(API + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`POST ${url} ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
};
const patch = async (url, body, token) => {
  const r = await fetch(API + url, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`PATCH ${url} ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.text().then((t) => (t ? JSON.parse(t) : null));
};
const get = async (url, token) => {
  const r = await fetch(API + url, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`GET ${url} ${r.status}`);
  return r.json();
};

const register = async (email, name = 'Chart Owner') => {
  const reg = await post('/auth/register', { email, password: 'password123', name });
  return reg?.accessToken ?? (await post('/auth/login', { email, password: 'password123' })).accessToken;
};

await waitFor(`${API}/health`, 40000);
await waitFor('http://localhost:3100', 60000);

const SHOT_ONLY = process.env.RID && process.env.TOKEN;
const owner = SHOT_ONLY ? process.env.TOKEN : await register(`charts-${stamp}@test.com`);
const courier1 = await register(`c1-${stamp}@test.com`, 'Karim Adel');
const courier2 = await register(`c2-${stamp}@test.com`, 'Mona Salem');

const rest = SHOT_ONLY ? { id: process.env.RID } : await post('/restaurants', { name: `مطعم المندوبين ${stamp}`, nameEn: `Courier Kitchen ${stamp}` }, owner);
const rid = rest.id;
if (SHOT_ONLY) {
  await waitFor(`${API}/health`, 40000);
  await waitFor('http://localhost:3100', 60000);
}
if (!SHOT_ONLY) {
execFileSync(process.execPath, [path.join(root, 'apps/web/e2e/upgrade-plan.mjs'), rid, 'pro'], { env: { ...process.env, DATABASE_URL: DB_URL }, cwd: root });
execFileSync(process.execPath, [path.join(root, 'apps/web/e2e/add-member.mjs'), rid, `c1-${stamp}@test.com`, 'COURIER'], { env: { ...process.env, DATABASE_URL: DB_URL }, cwd: root });
execFileSync(process.execPath, [path.join(root, 'apps/web/e2e/add-member.mjs'), rid, `c2-${stamp}@test.com`, 'COURIER'], { env: { ...process.env, DATABASE_URL: DB_URL }, cwd: root });

const menu = await post(`/restaurants/${rid}/menus`, { name: 'منيو المندوبين' }, owner);
const cat = await post(`/restaurants/${rid}/menus/${menu.id}/categories`, { name: 'أطباق' }, owner);
const prod = await post(`/restaurants/${rid}/categories/${cat.id}/products`, { name: 'كبسة لحم', basePrice: 120 }, owner);
await patch(`/restaurants/${rid}/settings`, { openingHours: null, prepMinutes: 25 }, owner);
const zoneRow = await post(`/restaurants/${rid}/delivery-zones`, { name: 'سموحة', fee: 15, minOrder: 0, etaMinutes: 30 }, owner);
await post(`/restaurants/${rid}/menus/${menu.id}/publish`, {}, owner);

const place = async (phone) => {
  const order = await post(`/public/menus/${rest.slug}/orders`, {
    type: 'DELIVERY', customerName: 'منى سعيد', customerPhone: phone,
    customerAddress: '١٢ شارع سعد زغلول', deliveryZoneId: zoneRow.id,
    items: [{ productId: prod.id, quantity: 1 }],
  });
  return order;
};
const setStatus = (id, status, collectedMethod) =>
  patch(`/restaurants/${rid}/orders/${id}/status`, { status, ...(collectedMethod ? { collectedMethod } : {}) }, owner);
const assign = (id, userId) =>
  patch(`/restaurants/${rid}/orders/${id}/courier-assignment`, { courierUserId: userId }, owner);

const staffRaw = await get(`/restaurants/${rid}/staff`, owner);
const staff = Array.isArray(staffRaw) ? staffRaw : (staffRaw.members ?? staffRaw.staff ?? staffRaw.rows ?? []);
if (!Array.isArray(staff) || staff.length === 0) console.log('STAFF SHAPE', JSON.stringify(staffRaw).slice(0, 300));
const emailOf = (m) => (m.user?.email ?? m.email ?? '').toLowerCase();
const byEmail = (email) => {
  const m = staff.find((x) => emailOf(x) === email);
  return m?.userId ?? m?.user?.id ?? null;
};
const members = staff.filter((m) => (m.role ?? '') === 'COURIER');

// four delivered orders: two per courier, cash and card, plus one still on the road
const plan = [
  ['01099887001', byEmail(`c1-${stamp}@test.com`) ?? members[0]?.userId, 'CASH'],
  ['01099887002', byEmail(`c1-${stamp}@test.com`) ?? members[0]?.userId, 'CASH'],
  ['01099887003', byEmail(`c2-${stamp}@test.com`) ?? members[1]?.userId, 'CARD'],
  ['01099887004', byEmail(`c2-${stamp}@test.com`) ?? members[1]?.userId, 'CASH'],
];
for (const [phone, courierId, method] of plan) {
  const o = await place(phone);
  await setStatus(o.id, 'CONFIRMED');
  await setStatus(o.id, 'PREPARING');
  await setStatus(o.id, 'READY');
  if (courierId) await assign(o.id, courierId);
  await setStatus(o.id, 'OUT_FOR_DELIVERY');
  await setStatus(o.id, 'COMPLETED', method);
}
const live = await place('01099887005');
await setStatus(live.id, 'CONFIRMED');
await setStatus(live.id, 'PREPARING');
await setStatus(live.id, 'READY');
const liveCourier = byEmail(`c1-${stamp}@test.com`) ?? members[0]?.userId;
if (liveCourier) await assign(live.id, liveCourier);
await setStatus(live.id, 'OUT_FOR_DELIVERY');
// couriers set photos through the real endpoint (AVATAR / AVATAR2 files; courier 2 keeps the initial without AVATAR2)
{
  const { readFileSync } = await import('node:fs');
  for (const [file, tok] of [[process.env.AVATAR ?? '/tmp/avatar.png', courier1], [process.env.AVATAR2, courier2]]) {
    if (!file) continue;
    const fd = new FormData();
    const type = /\.jpe?g$/i.test(file) ? 'image/jpeg' : 'image/png';
    fd.append('file', new Blob([readFileSync(file)], { type }), 'a' + (type === 'image/jpeg' ? '.jpg' : '.png'));
    const up = await fetch(`${API}/restaurants/${rid}/courier/photo`, { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: fd });
    console.log('photo upload', up.status);
  }
}
console.log('data ready', rid);
}

const shot = async (name, viewport) => {
  const browser = await chromium.launch();
  const mobile = viewport.width < 600;
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
  await ctx.addInitScript((t) => {
    localStorage.setItem('accessToken', t);
    localStorage.setItem('refreshToken', '');
  }, owner);
  const page = await ctx.newPage();
  await page.goto(`http://localhost:3100/dashboard/restaurants/${rid}/couriers`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: path.join(SHOTS, `${name}-top.png`) });
  await page.evaluate(() => window.scrollTo({ top: 620, behavior: 'instant' }));
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS, `${name}-charts.png`) });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${name}-full.png`), fullPage: true });
  console.log(name, 'shot', page.url());
  await ctx.close();
  await browser.close();
};

await shot('phone', { width: 390, height: 844 });
await shot('desktop', { width: 1440, height: 900 });
api.kill();
web.kill();
process.exit(0);
