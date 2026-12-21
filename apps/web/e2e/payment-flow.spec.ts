import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { createHmac } from 'node:crypto';

const API = 'http://localhost:3001/api/v1';
const HMAC_SECRET = 'pw-paymob-hmac-secret';

/** Mirrors PaymobService.verifyWebhookHmac's field order. */
function paymobHmac(obj: Record<string, unknown>, secret: string): string {
  const source = (obj.source_data ?? {}) as Record<string, unknown>;
  const fields: unknown[] = [
    obj.amount_cents, obj.created_at, obj.currency, obj.error_occured,
    obj.has_parent_transaction, obj.id, obj.integration_id, obj.is_3d_secure,
    obj.is_auth, obj.is_capture, obj.is_refunded, obj.is_standalone_payment,
    obj.is_voided, obj.order, obj.owner, obj.pending,
    source.pan, source.sub_type, source.type, obj.success,
  ];
  return createHmac('sha512', secret).update(fields.map((f) => String(f ?? '')).join('')).digest('hex');
}

async function sendWebhook(request: APIRequestContext, orderId: string, amountCents: number, success: boolean) {
  const obj: Record<string, unknown> = {
    amount_cents: amountCents, created_at: '2026-11-30T00:00:00.000000', currency: 'EGP',
    error_occured: false, has_parent_transaction: false, id: 920001 + Math.floor(Math.random() * 1000),
    integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false,
    is_refunded: false, is_standalone_payment: true, is_voided: false,
    order: 777, owner: 555, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success, special_reference: `order:${orderId}`,
  };
  const hmac = paymobHmac(obj, HMAC_SECRET);
  const res = await request.post(`${API}/billing/webhooks/paymob?hmac=${hmac}`, { data: { obj } });
  expect(res.ok()).toBe(true);
}

test.use({ video: { mode: 'on' } });

test.describe('online payment flow (real browser + real API + mock Paymob)', () => {
  const email = `pw-pay-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';
  let token = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Pay' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    token = login.accessToken;
    const headers = { authorization: `Bearer ${token}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الدفع ${Date.now()}` } })).json();
    slug = rest.slug;
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, {
      headers, data: { name: 'كبدة', basePrice: 100 },
    });
    const pub = await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);
  });

  /** This test's own order, found by the phone it was placed with. */
  async function orderIdOf(request: APIRequestContext, phone: string): Promise<string> {
    const res = await request.get(`${API}/restaurants/${restaurantId}/orders`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const orders = await res.json();
    return orders.find((o: { customerPhone: string }) => o.customerPhone === phone).id;
  }

  /** Place a PICKUP order through the real UI (drawer opens on add). */
  async function placeOnlineOrder(page: Page, phone: string) {
    await page.goto(`/m/${slug}`);
    await page.locator('article', { hasText: 'كبدة' }).first().locator('button[aria-label="add to cart"]').click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
    await drawer.locator('button', { hasText: 'استلام من الفرع' }).click();
    await drawer.locator('input').first().fill('عميل الدفع');
    await drawer.locator('input[dir=ltr]').fill(phone);
    return drawer;
  }

  test('selector visible, redirect to checkout, webhook flips return page to Paid', async ({ page, request }) => {
    const drawer = await placeOnlineOrder(page, '01010101010');

    // Payment method toggle exists and ONLINE is selectable
    const online = drawer.getByRole('radio', { name: 'دفع أونلاين بالبطاقة' });
    await expect(online).toBeVisible();
    await page.screenshot({ path: 'test-results/pay-1-checkout-selector.png' });
    await online.click();
    await expect(online).toHaveAttribute('aria-checked', 'true');

    await drawer.getByRole('button', { name: 'ادفع الآن' }).click();

    // Browser lands on the (mock) hosted checkout
    await page.waitForURL(/127\.0\.0\.1:4199\/unifiedcheckout/);
    await expect(page.getByText('Mock Paymob Checkout')).toBeVisible();
    await page.screenshot({ path: 'test-results/pay-2-mock-checkout.png' });
    await page.getByRole('link', { name: 'Complete payment' }).click();

    // Return page: still pending until the webhook lands
    await page.waitForURL(new RegExp(`/m/${slug}/order`));
    await expect(page.getByText('في انتظار الدفع', { exact: true })).toBeVisible();

    // Paymob webhook arrives -> page polls and flips to Paid
    const id = await orderIdOf(request, '01010101010');
    await sendWebhook(request, id, 10000, true);
    await expect(page.getByText('تم الدفع', { exact: true })).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1300); // let the check-draw celebration finish
    await page.screenshot({ path: 'test-results/pay-3-paid.png' });

    // mobile viewport: same page must read well on a phone
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/pay-3b-paid-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  test('bad or suspended slug gets the styled not-found page', async ({ page }) => {
    await page.goto('/m/no-such-restaurant-zzz');
    // a guest who scans a dead code gets the menu-specific page, not the raw 404
    await expect(page.getByText('المنيو ده مش متاح دلوقتي')).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/pay-6-notfound.png' });
  });

  test('failed payment shows retry, retry issues a fresh checkout', async ({ page, request }) => {
    const drawer2 = await placeOnlineOrder(page, '01020202020');
    await drawer2.getByRole('radio', { name: 'دفع أونلاين بالبطاقة' }).click();
    await drawer2.getByRole('button', { name: 'ادفع الآن' }).click();
    await page.waitForURL(/127\.0\.0\.1:4199\/unifiedcheckout/);
    await page.getByRole('link', { name: 'Fail payment' }).click();
    await page.waitForURL(new RegExp(`/m/${slug}/order`));

    const id = await orderIdOf(request, '01020202020');
    await sendWebhook(request, id, 10000, false);

    const retryBtn = page.getByRole('button', { name: 'حاول الدفع تاني' });
    await expect(retryBtn).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('فشل الدفع', { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(900); // let the entrance animation settle for the shot
    await page.screenshot({ path: 'test-results/pay-4-failed-retry.png' });

    // Retry -> fresh intention -> browser back at the checkout
    await retryBtn.click();
    await page.waitForURL(/127\.0\.0\.1:4199\/unifiedcheckout/);
    await page.getByRole('link', { name: 'Complete payment' }).click();
    await page.waitForURL(new RegExp(`/m/${slug}/order`));
    await sendWebhook(request, id, 10000, true);
    await expect(page.getByText('تم الدفع', { exact: true })).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200); // check-draw + pop settle
    await page.screenshot({ path: 'test-results/pay-5-retry-paid.png' });
  });
});
