import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const HMAC_SECRET = 'pw-paymob-hmac-secret';
const RUN = Date.now();
let txn = 940000 + (RUN % 1000) * 10;

function paymobHmac(obj: Record<string, unknown>): string {
  const source = (obj.source_data ?? {}) as Record<string, unknown>;
  const f: unknown[] = [obj.amount_cents, obj.created_at, obj.currency, obj.error_occured, obj.has_parent_transaction, obj.id,
    obj.integration_id, obj.is_3d_secure, obj.is_auth, obj.is_capture, obj.is_refunded, obj.is_standalone_payment,
    obj.is_voided, obj.order, obj.owner, obj.pending, source.pan, source.sub_type, source.type, obj.success];
  return createHmac('sha512', HMAC_SECRET).update(f.map((x) => String(x ?? '')).join('')).digest('hex');
}
/** The signed webhook Paymob would send. Mock only: no real Paymob was contacted. */
async function webhook(request: APIRequestContext, invoice: { id: string; amount: string; currency: string }, success: boolean) {
  const obj: Record<string, unknown> = {
    amount_cents: Math.round(Number(invoice.amount) * 100), created_at: '2026-12-02T00:00:00.000000', currency: invoice.currency,
    error_occured: false, has_parent_transaction: false, id: ++txn, integration_id: 12345, is_3d_secure: true, is_auth: false,
    is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false, order: 1, owner: 1, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, success, special_reference: invoice.id,
  };
  const res = await request.post(`${API}/billing/webhooks/paymob?hmac=${paymobHmac(obj)}`, { data: { obj } });
  expect(res.ok()).toBe(true);
}
function db(script: string, ...args: string[]) {
  execFileSync(process.execPath, [path.resolve(__dirname, script), ...args], {
    env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' }, stdio: 'pipe',
  });
}
async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', 'password123');
  await page.click('button:has-text("دخول")');
  await page.waitForURL(/dashboard/, { timeout: 15000 });
}

test.describe.serial('plan upgrade, cancel, resume, expiry (real browser + API + DB; Paymob is a local mock)', () => {
  const ownerEmail = `pw-plan-owner-${RUN}@test.com`;
  const kitchenEmail = `pw-plan-kitchen-${RUN}@test.com`;
  let ownerToken = '';
  let restaurantId = '';
  let headers: Record<string, string> = {};

  async function latestInvoice(request: APIRequestContext) {
    const list = await (await request.get(`${API}/restaurants/${restaurantId}/invoices`, { headers })).json();
    return list[0] as { id: string; amount: string; currency: string; status: string };
  }

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email: ownerEmail, password: 'password123', name: 'PW Plan Owner' } });
    ownerToken = (await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json()).accessToken;
    headers = { authorization: `Bearer ${ownerToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الخطط ${RUN}` } })).json();
    restaurantId = rest.id;
    await request.post(`${API}/auth/register`, { data: { email: kitchenEmail, password: 'password123', name: 'PW Plan Kitchen' } });
  });

  test('trial: billing page shows trial + staff off; a failed payment changes nothing', async ({ page, request }) => {
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await expect(page.locator('.bill-status')).toHaveText('فترة تجريبية', { timeout: 10000 });
    await expect(page.getByText('حسابات الفريق متوقفة على خطتك الحالية')).toBeVisible();
    await expect(page.locator('.bill-plan')).toHaveCount(2);
    await page.getByRole('button', { name: 'رقّي لـ Pro' }).click();
    await page.waitForURL(/unifiedcheckout/, { timeout: 10000 });
    await page.click('#pay-fail');
    await page.waitForURL(/billing\?result=failed/);
    await expect(page.getByText('الدفع ما تمّش')).toBeVisible();
    const inv = await latestInvoice(request);
    await webhook(request, inv, false);
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await expect(page.locator('.bill-status')).toHaveText('فترة تجريبية');
    await expect(page.getByText('الدفع ما تمّش')).toHaveCount(0);
  });

  test('upgrade to Pro: checkout, webhook, banner flips, plan is Pro, team page unlocks', async ({ page, request }) => {
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await page.getByRole('button', { name: 'رقّي لـ Pro' }).click();
    await page.waitForURL(/unifiedcheckout/, { timeout: 10000 });
    const inv = await latestInvoice(request);
    expect(inv.amount).toBe('499');
    await page.click('#pay-success');
    await page.waitForURL(/billing\?result=success/);
    // redirect alone does not upgrade: still checking
    await expect(page.getByText('بنتأكد من الدفع')).toBeVisible();
    await expect(page.locator('.bill-status')).toHaveText('فترة تجريبية');
    await webhook(request, inv, true);
    await expect(page.getByText('تم الدفع وبقت خطتك Pro')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.bill-status')).toHaveText('نشط');
    await expect(page.locator('.bill-plan[data-plan=pro] .badge')).toHaveText('خطتك الحالية');
    await expect(page.getByText('حسابات الفريق شغالة')).toBeVisible();
    await page.goto(`/dashboard/restaurants/${restaurantId}/team`);
    await expect(page.getByText('ادعُ عضو للفريق')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('خطتك فيها حساب المالك بس')).toHaveCount(0);
  });

  test('cancel needs a second click, keeps Pro until the period end, and resume restores renewal', async ({ page }) => {
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await page.getByRole('button', { name: 'إلغاء التجديد' }).click();
    await expect(page.locator('.bill-status')).toHaveText('نشط'); // first click only asks
    await page.getByRole('button', { name: 'أكيد؟ اضغط تاني للتأكيد' }).click();
    await expect(page.locator('.bill-status')).toHaveText('ملغي', { timeout: 10000 });
    await expect(page.getByText('التجديد ملغي. الخطة شغالة لحد').first()).toBeVisible();
    await expect(page.getByText('حسابات الفريق شغالة')).toBeVisible(); // paid time is kept
    await page.getByRole('button', { name: 'رجّع التجديد' }).click();
    await expect(page.locator('.bill-status')).toHaveText('نشط', { timeout: 10000 });
  });

  test('expired subscription: staff see the disabled notice; a new upgrade brings them back', async ({ browser, page, request }) => {
    // kitchen account on the Pro restaurant
    db('add-member.mjs', restaurantId, kitchenEmail, 'KITCHEN');
    const kctx = await browser.newContext();
    const kpage = await kctx.newPage();
    await login(kpage, kitchenEmail);
    await kpage.goto(`/dashboard/restaurants/${restaurantId}/kitchen`);
    await expect(kpage.getByText('للتحضير')).toBeVisible({ timeout: 10000 });

    // cancel, then the paid period ends
    await login(page, ownerEmail);
    await request.post(`${API}/restaurants/${restaurantId}/subscription/cancel`, { headers });
    db('set-sub.mjs', restaurantId, 'EXPIRED', '-2');
    await kpage.reload();
    await expect(kpage.getByText('الحساب ده متوقف')).toBeVisible({ timeout: 10000 });
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await expect(page.locator('.bill-status')).toHaveText('منتهي', { timeout: 10000 });
    await expect(page.getByText('حسابات الفريق متوقفة على خطتك الحالية')).toBeVisible();
    await page.goto(`/dashboard/restaurants/${restaurantId}/team`);
    await expect(page.getByText('خطتك فيها حساب المالك بس')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('متوقف بسبب الخطة')).toBeVisible(); // kitchen listed, data kept

    // upgrade again through the same flow
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await page.getByRole('button', { name: 'رقّي لـ Pro' }).click();
    await page.waitForURL(/unifiedcheckout/);
    const inv = await latestInvoice(request);
    await page.click('#pay-success');
    await webhook(request, inv, true);
    await expect(page.getByText('تم الدفع وبقت خطتك Pro')).toBeVisible({ timeout: 15000 });
    await kpage.goto(`/dashboard/restaurants/${restaurantId}/kitchen`);
    await expect(kpage.getByText('للتحضير')).toBeVisible({ timeout: 10000 });
    await kctx.close();
  });

  test('billing is owner-only in the UI: a manager has no billing nav and is redirected', async ({ browser, request }) => {
    const mEmail = `pw-plan-manager-${RUN}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email: mEmail, password: 'password123', name: 'PW Plan Manager' } });
    db('add-member.mjs', restaurantId, mEmail, 'MANAGER');
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await login(page, mEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.oside-nav')).toContainText('التحليلات', { timeout: 10000 });
    await expect(page.locator('.oside-nav')).not.toContainText('الاشتراك');
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    // billing is not a manager's section: the page shows the blocked panel instead
    await expect(page.locator('[data-testid="not-allowed"]')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('الاشتراك')).toHaveCount(0);
    await ctx.close();
  });
});
