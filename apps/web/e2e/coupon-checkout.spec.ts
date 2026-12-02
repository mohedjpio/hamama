import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { Client } from 'pg';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

// Real browser + real API + real DB. Paymob is a local mock; no real gateway was contacted.
// SHOTS=<dir> writes desktop + mobile screenshots; VIDEO=1 records the desktop flow.
const API = 'http://localhost:3001/api/v1';
const OUT = process.env.SHOTS ?? '';
const RUN = Date.now();
const TAG = String(RUN).slice(-7);
const HMAC_SECRET = 'pw-paymob-hmac-secret';
let txn = 960000 + (RUN % 1000) * 10;

function paymobHmac(obj: Record<string, unknown>): string {
  const source = (obj.source_data ?? {}) as Record<string, unknown>;
  const f: unknown[] = [obj.amount_cents, obj.created_at, obj.currency, obj.error_occured, obj.has_parent_transaction, obj.id,
    obj.integration_id, obj.is_3d_secure, obj.is_auth, obj.is_capture, obj.is_refunded, obj.is_standalone_payment,
    obj.is_voided, obj.order, obj.owner, obj.pending, source.pan, source.sub_type, source.type, obj.success];
  return createHmac('sha512', HMAC_SECRET).update(f.map((x) => String(x ?? '')).join('')).digest('hex');
}
async function webhook(request: APIRequestContext, invoiceId: string, amountCents: number) {
  const obj: Record<string, unknown> = {
    amount_cents: amountCents, created_at: '2026-12-02T00:00:00.000000', currency: 'EGP',
    error_occured: false, has_parent_transaction: false, id: ++txn, integration_id: 12345, is_3d_secure: true, is_auth: false,
    is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false, order: 1, owner: 1, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, success: true, special_reference: invoiceId,
  };
  return request.post(`${API}/billing/webhooks/paymob?hmac=${paymobHmac(obj)}`, { data: { obj } });
}
async function grantAdmin(email: string) {
  const db = new Client({ host: 'localhost', port: 5433, user: 'postgres', password: 'postgres', database: 'menusaas' });
  await db.connect();
  try {
    const u = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
    const r = await db.query('INSERT INTO "PlatformRole" (id, name) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id', [randomUUID(), 'pw-coupon-admin']);
    await db.query('INSERT INTO "PlatformPermission" (id, "roleId", action) VALUES ($1, $2, $3) ON CONFLICT ("roleId", action) DO NOTHING', [randomUUID(), r.rows[0].id, 'coupons.manage']);
    await db.query('INSERT INTO "PlatformAdmin" ("userId", "roleId") VALUES ($1, $2) ON CONFLICT ("userId") DO UPDATE SET "roleId" = EXCLUDED."roleId", "totpEnabled" = false, "totpSecret" = NULL', [u.rows[0].id, r.rows[0].id]);
  } finally { await db.end(); }
}
const AR = '٠١٢٣٤٥٦٧٨٩';
/** Prices render in Arabic-Indic digits; compare on plain digits. */
async function hasNum(loc: import('@playwright/test').Locator, want: string) {
  await expect.poll(async () => (await loc.innerText()).replace(/[٠-٩]/g, (d) => String(AR.indexOf(d))).replace(/٫/g, '.').replace(/[,٬]/g, ''), { timeout: 10000 }).toContain(want);
}
async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', 'password123');
  await page.click('.af-submit');
  await page.waitForURL('**/dashboard');
}

test.describe.serial('billing coupons (real browser + API + DB; Paymob is a local mock)', () => {
  test.setTimeout(110000);
  const adminEmail = `pw-cp-admin-${RUN}@test.com`;
  const ownerEmail = `pw-cp-owner-${RUN}@test.com`;
  const owner2Email = `pw-cp-owner2-${RUN}@test.com`;
  const codes = { pct: `PW20-${TAG}`, off: `PWOFF-${TAG}`, old: `PWOLD-${TAG}`, once: `PWONE-${TAG}`, free: `PWFREE-${TAG}`, dead: `PWDEAD-${TAG}` };
  let adminH: Record<string, string> = {}; let ownerH: Record<string, string> = {}; let owner2H: Record<string, string> = {};
  let rest1 = ''; let rest2 = '';
  const url = (id: string) => `/dashboard/restaurants/${id}/billing`;
  const apply = async (page: Page, code: string) => { await page.fill('#coupon-input', code); await page.getByRole('button', { name: 'تطبيق' }).click(); };

  async function shot(page: Page, name: string, vp: string) {
    if (!OUT) return;
    mkdirSync(OUT, { recursive: true });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${name}-${vp}.png`, fullPage: true });
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(`${name}-${vp} horizontal overflow px: ${ov}`);
  }

  test.beforeAll(async ({ request }) => {
    for (const e of [adminEmail, ownerEmail, owner2Email]) await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW Coupon' } });
    await grantAdmin(adminEmail);
    const tok = async (e: string) => (await (await request.post(`${API}/auth/login`, { data: { email: e, password: 'password123' } })).json()).accessToken;
    adminH = { authorization: `Bearer ${await tok(adminEmail)}` };
    ownerH = { authorization: `Bearer ${await tok(ownerEmail)}` };
    owner2H = { authorization: `Bearer ${await tok(owner2Email)}` };
    rest1 = (await (await request.post(`${API}/restaurants`, { headers: ownerH, data: { name: `مطعم الكوبون ${RUN}` } })).json()).id;
    rest2 = (await (await request.post(`${API}/restaurants`, { headers: owner2H, data: { name: `مطعم الكوبون٢ ${RUN}` } })).json()).id;
    const mk = (data: Record<string, unknown>) => request.post(`${API}/admin/coupons`, { headers: adminH, data });
    for (const r of [
      await mk({ code: codes.pct, percentOff: 20 }), await mk({ code: codes.off, amountOff: 100 }),
      await mk({ code: codes.old, percentOff: 10, expiresAt: '2020-01-01T00:00:00Z' }),
      await mk({ code: codes.once, percentOff: 10, maxRedemptions: 1 }), await mk({ code: codes.free, amountOff: 99999 }),
      await mk({ code: codes.dead, percentOff: 10 }),
    ]) expect(r.status()).toBe(201);
    const list = await (await request.get(`${API}/admin/coupons`, { headers: adminH })).json();
    const dead = list.find((c: { code: string }) => c.code === codes.dead);
    await request.post(`${API}/admin/coupons/${dead.id}/deactivate`, { headers: adminH });
  });

  test('every bad code gets its own clear Arabic message and changes no price', async ({ page }) => {
    // exhausted: another restaurant uses the single-use code first (real checkout, real redemption)
    const plans = await (await page.request.get(`${API}/plans`)).json();
    const pro = plans.find((p: { code: string }) => p.code === 'pro');
    const co = await page.request.post(`${API}/restaurants/${rest2}/subscription/checkout`, { headers: owner2H, data: { planId: pro.id, interval: 'MONTHLY', couponCode: codes.once } });
    expect(co.status()).toBe(201);

    await login(page, ownerEmail);
    await page.goto(url(rest1));
    await expect(page.locator('.bill-plan')).toHaveCount(2);
    await apply(page, '');
    await expect(page.getByTestId('coupon-error')).toHaveText('اكتب الكود الأول');
    const cases: Array<[string, string]> = [
      [`NOPE-${TAG}`, 'الكود ده مش موجود. اتأكد من الكتابة.'],
      [codes.old, 'الكوبون ده انتهت صلاحيته.'],
      [codes.dead, 'الكوبون ده اتوقف ومش شغال دلوقتي.'],
      [codes.once, 'الكوبون ده خلص عدد مرات استخدامه.'],
      [codes.free, 'الكوبون ده بيخلّي الإجمالي صفر، ومش بنقدر ندفع بمبلغ صفر. جرّب كوبون تاني.'],
    ];
    for (const [code, msg] of cases) {
      await apply(page, code);
      await expect(page.getByTestId('coupon-error')).toHaveText(msg);
      await expect(page.getByTestId('coupon-applied')).toHaveCount(0);
      await hasNum(page.getByTestId('price-pro'), '499');
    }
    await shot(page, 'coupon-error', 'desktop');
  });

  test('valid coupon: discount shown before paying, checkout charges exactly that, webhook must match, plan upgrades', async ({ page, request }) => {
    await login(page, ownerEmail);
    await page.goto(url(rest1));
    await apply(page, codes.pct.toLowerCase()); // case-insensitive lookup
    await expect(page.getByTestId('coupon-applied')).toBeVisible();
    // pro 499 -> 399.20, starter 199 -> 159.20 (server computed)
    await hasNum(page.getByTestId('price-pro'), '399.20');
    await hasNum(page.getByTestId('price-starter'), '159.20');
    await expect(page.getByTestId('disc-pro')).toContainText('خصم 20%');
    await hasNum(page.getByTestId('disc-pro').locator('s'), '499');
    // annual toggle recomputes from the server: 4990 * 0.8 = 3992
    await page.getByRole('button', { name: 'سنوي (خصم شهرين)' }).click();
    await hasNum(page.getByTestId('price-pro'), '3992');
    await page.getByRole('button', { name: /شهري/ }).first().click();
    await hasNum(page.getByTestId('price-pro'), '399.20');
    await shot(page, 'coupon-applied', 'desktop');

    await page.getByRole('button', { name: 'رقّي لـ Pro' }).click();
    await page.waitForURL(/unifiedcheckout/, { timeout: 10000 });
    const inv = (await (await request.get(`${API}/restaurants/${rest1}/invoices`, { headers: ownerH })).json())[0];
    expect(Number(inv.amount)).toBe(399.2);
    expect(inv.status).toBe('PENDING');
    // a payment for the FULL price must not activate the discounted invoice
    await webhook(request, inv.id, 49900);
    let sub = await (await request.get(`${API}/restaurants/${rest1}/subscription`, { headers: ownerH })).json();
    expect(sub.status).toBe('TRIAL');
    // the exact discounted amount does
    const ok = await webhook(request, inv.id, 39920);
    expect(ok.status()).toBe(200);
    await page.goto(url(rest1) + '?result=success');
    await expect(page.getByText('تم الدفع وبقت خطتك Pro')).toBeVisible({ timeout: 15000 });
    sub = await (await request.get(`${API}/restaurants/${rest1}/subscription`, { headers: ownerH })).json();
    expect(sub.status).toBe('ACTIVE');
    const paid = (await (await request.get(`${API}/restaurants/${rest1}/invoices`, { headers: ownerH })).json())[0];
    expect(paid.status).toBe('PAID');
    expect(Number(paid.amount)).toBe(399.2);
    // the same restaurant cannot use that code again
    await page.goto(url(rest1));
    await apply(page, codes.pct);
    await expect(page.getByTestId('coupon-error')).toHaveText('انت استخدمت الكوبون ده قبل كده.');
  });

  test('fixed amount coupon, remove restores prices, reduced motion, keyboard submit', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await login(page, owner2Email);
    await page.goto(url(rest2));
    await page.fill('#coupon-input', codes.off);
    await page.press('#coupon-input', 'Enter');
    await hasNum(page.getByTestId('price-pro'), '399');
    await expect(page.getByTestId('disc-pro')).toContainText('خصم 100 جنيه');
    await expect(page.locator('.bill-disc').first()).toHaveCSS('animation-name', 'none');
    await page.getByRole('button', { name: 'شيل الكوبون' }).click();
    await hasNum(page.getByTestId('price-pro'), '499');
    await expect(page.getByTestId('disc-pro')).toHaveCount(0);
    await expect(page.locator('#coupon-input')).toHaveValue('');
    await ctx.close();
  });

  test('screens: desktop + mobile, recording', async ({ browser }) => {
    test.skip(!OUT, 'SHOTS only');
    for (const [vp, size] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
      const ctx = await browser.newContext({ viewport: size, isMobile: vp === 'mobile', hasTouch: vp === 'mobile',
        ...(process.env.VIDEO ? { recordVideo: { dir: `${OUT}/video-${vp}`, size } } : {}) });
      const page = await ctx.newPage();
      await login(page, owner2Email);
      await page.goto(url(rest2));
      await expect(page.locator('.bill-plan')).toHaveCount(2);
      await shot(page, 'coupon-empty', vp);
      await apply(page, `NOPE-${TAG}`);
      await expect(page.getByTestId('coupon-error')).toBeVisible();
      await shot(page, 'coupon-error', vp);
      await page.fill('#coupon-input', '');
      await apply(page, codes.off);
      await expect(page.getByTestId('coupon-applied')).toBeVisible();
      await shot(page, 'coupon-applied', vp);
      await page.waitForTimeout(800);
      await ctx.close();
    }
  });
});
