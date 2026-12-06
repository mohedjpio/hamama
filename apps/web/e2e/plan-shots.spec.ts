import { test, chromium, expect, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

// Visual evidence for the plan upgrade screen. Only with SHOTS=<dir>; VIDEO=1 records the desktop flow.
const API = 'http://localhost:3001/api/v1';
const WEB = 'http://localhost:3100';
const OUT = process.env.SHOTS ?? '';
const RUN = Date.now();
let txn = 950000 + (RUN % 1000) * 10;

function hmac(obj: Record<string, unknown>) {
  const s = (obj.source_data ?? {}) as Record<string, unknown>;
  const f = [obj.amount_cents, obj.created_at, obj.currency, obj.error_occured, obj.has_parent_transaction, obj.id, obj.integration_id,
    obj.is_3d_secure, obj.is_auth, obj.is_capture, obj.is_refunded, obj.is_standalone_payment, obj.is_voided, obj.order, obj.owner,
    obj.pending, s.pan, s.sub_type, s.type, obj.success];
  return createHmac('sha512', 'pw-paymob-hmac-secret').update(f.map((x) => String(x ?? '')).join('')).digest('hex');
}
function db(script: string, ...args: string[]) {
  execFileSync(process.execPath, [path.resolve(__dirname, script), ...args], { env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' }, stdio: 'pipe' });
}
async function shot(page: Page, name: string, vp: string) {
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${OUT}/${name}-${vp}.png` });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`${name}-${vp} horizontal overflow px: ${sw}`);
}

test('plan upgrade visual pass', async ({ request }) => {
  test.skip(!OUT, 'SHOTS only');
  test.setTimeout(115000);
  mkdirSync(OUT, { recursive: true });
  const email = `pw-pshot-${RUN}@test.com`;
  const kEmail = `pw-pshot-k-${RUN}@test.com`;
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'مالك الخطط' } });
  const owner = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  const headers = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الاشتراك ${RUN}` } })).json();
  await request.post(`${API}/auth/register`, { data: { email: kEmail, password: 'password123', name: 'شيف' } });
  const kitchen = await (await request.post(`${API}/auth/login`, { data: { email: kEmail, password: 'password123' } })).json();
  const pay = async (success: boolean) => {
    const inv = (await (await request.get(`${API}/restaurants/${rest.id}/invoices`, { headers })).json())[0];
    const obj: Record<string, unknown> = { amount_cents: Math.round(Number(inv.amount) * 100), created_at: '2026-12-02T00:00:00.000000', currency: inv.currency,
      error_occured: false, has_parent_transaction: false, id: ++txn, integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false,
      is_refunded: false, is_standalone_payment: true, is_voided: false, order: 1, owner: 1, pending: false,
      source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, success, special_reference: inv.id };
    expect((await request.post(`${API}/billing/webhooks/paymob?hmac=${hmac(obj)}`, { data: { obj } })).ok()).toBe(true);
  };

  const browser = await chromium.launch();
  const sizes = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } } as const;
  const ctxFor = (vp: 'desktop' | 'mobile', tokens: { accessToken: string; refreshToken: string }, video = false) =>
    browser.newContext({ viewport: sizes[vp], isMobile: vp === 'mobile', hasTouch: vp === 'mobile',
      ...(video ? { recordVideo: { dir: `${OUT}/video-${vp}`, size: sizes[vp] } } : {}) }).then(async (ctx) => {
      await ctx.addInitScript(([a, r]) => { try { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); } catch { /* */ } }, [tokens.accessToken, tokens.refreshToken]);
      return ctx;
    });
  const url = `${WEB}/dashboard/restaurants/${rest.id}/billing`;

  // 1. desktop, recorded: trial -> checkout (mock) -> paid -> cancel -> resume
  const dctx = await ctxFor('desktop', owner, !!process.env.VIDEO);
  const d = await dctx.newPage();
  await d.goto(url);
  await expect(d.locator('.bill-status')).toHaveText('فترة تجريبية', { timeout: 10000 });
  console.log('STEP 66');
  await shot(d, 'billing-trial', 'desktop');
  console.log('STEP 67');
  await d.goto(`${WEB}/dashboard/restaurants/${rest.id}/team`);
  console.log('STEP 68');
  await expect(d.getByText('خطتك فيها حساب المالك بس')).toBeVisible({ timeout: 10000 });
  console.log('STEP 69');
  await shot(d, 'team-upgrade-link', 'desktop');
  console.log('STEP 70');
  await d.getByRole('link', { name: 'شوف الخطط' }).click();
  console.log('STEP 71');
  await d.waitForURL(/billing/);
  console.log('STEP 72');
  await expect(d.locator('.bill-status')).toHaveText('فترة تجريبية', { timeout: 10000 });
  console.log('STEP 73');
  await d.waitForTimeout(2000);
  console.log('STEP 74');
  await d.getByRole('button', { name: 'رقّي لـ Pro' }).click({ timeout: 8000 });
  console.log('STEP 75');
  await d.waitForTimeout(3000); console.log('URL', d.url()); await d.screenshot({path:'/tmp/dbg.png'});
  await d.waitForURL(/unifiedcheckout/, { timeout: 15000 });
  console.log('STEP 76');
  await d.waitForTimeout(900);
  console.log('STEP 77');
  await d.click('#pay-success');
  console.log('STEP 78');
  await d.waitForURL(/result=success/);
  console.log('STEP 79');
  await expect(d.getByText('بنتأكد من الدفع')).toBeVisible();
  console.log('STEP 80');
  await shot(d, 'billing-checking', 'desktop');
  console.log('STEP 81');
  await pay(true);
  console.log('STEP 82');
  await expect(d.getByText('تم الدفع وبقت خطتك Pro')).toBeVisible({ timeout: 15000 });
  await shot(d, 'billing-pro', 'desktop');
  await d.getByRole('button', { name: 'إلغاء التجديد' }).click();
  await d.waitForTimeout(700);
  await d.getByRole('button', { name: 'أكيد؟ اضغط تاني للتأكيد' }).click();
  await expect(d.locator('.bill-status')).toHaveText('ملغي', { timeout: 10000 });
  await shot(d, 'billing-cancelled', 'desktop');
  await d.getByRole('button', { name: 'رجّع التجديد' }).click();
  await expect(d.locator('.bill-status')).toHaveText('نشط', { timeout: 10000 });
  await d.waitForTimeout(1200);
  await dctx.close();

  // 2. mobile pass over the same states
  const mctx = await ctxFor('mobile', owner);
  const m = await mctx.newPage();
  await m.goto(url);
  await expect(m.locator('.bill-status')).toHaveText('نشط', { timeout: 10000 });
  await shot(m, 'billing-pro', 'mobile');
  await m.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await shot(m, 'billing-invoices', 'mobile');
  await request.post(`${API}/restaurants/${rest.id}/subscription/cancel`, { headers });
  await m.goto(url);
  await expect(m.locator('.bill-status')).toHaveText('ملغي', { timeout: 10000 });
  await shot(m, 'billing-cancelled', 'mobile');
  await mctx.close();

  // 3. expiry: staff notice + team page limit card (kitchen account listed as paused)
  db('add-member.mjs', rest.id, kEmail, 'KITCHEN');
  db('set-sub.mjs', rest.id, 'EXPIRED', '-2');
  for (const vp of ['desktop', 'mobile'] as const) {
    const kc = await ctxFor(vp, kitchen);
    const k = await kc.newPage();
    await k.goto(`${WEB}/dashboard/restaurants/${rest.id}/kitchen`);
    await expect(k.getByText('الحساب ده متوقف')).toBeVisible({ timeout: 10000 });
    await shot(k, 'staff-disabled-after-expiry', vp);
    await kc.close();
    const oc = await ctxFor(vp, owner);
    const o = await oc.newPage();
    await o.goto(url);
    await expect(o.locator('.bill-status')).toHaveText('منتهي', { timeout: 10000 });
    await shot(o, 'billing-expired', vp);
    await oc.close();
  }
  await browser.close();
});
