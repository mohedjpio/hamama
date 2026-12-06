import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();

/**
 * Customer order tracking: the customer places an order and watches the
 * status steps move as the owner advances them; once the order is out for
 * delivery, the courier's call/WhatsApp links appear.
 *
 * A courier is an account of the restaurant, not a name typed on the order:
 * the order is assigned to that account and the name and phone shown to the
 * customer come from it. The seed creates the account and sets its phone, the
 * way a real courier sets his own on his profile tab.
 */
test.describe('order tracking (real browser + real API + real DB)', () => {
  const email = `pw-track-${Date.now()}@test.com`;
  const courierEmail = `pw-track-c-${Date.now()}@test.com`;
  const COURIER_PHONE = '01005556677';
  let slug = '';
  let restaurantId = '';
  let courierUserId = '';
  let headers: Record<string, string> = {};

  test.beforeAll(async ({ request }) => {
    for (const e of [email, courierEmail]) {
      await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: e === courierEmail ? 'كابتن سيد' : 'PW Track' } });
    }
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم التتبع ${Date.now()}` } })).json();
    slug = rest.slug;
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, {
      headers, data: { name: 'برجر', basePrice: 60 },
    });
    const pub = await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);
    // Staff seats are a paid plan, and the courier is a staff account.
    script('upgrade-plan.mjs', restaurantId, 'pro');
    script('add-member.mjs', restaurantId, courierEmail, 'COURIER');

    const courierLogin = await (await request.post(`${API}/auth/login`, { data: { email: courierEmail, password: 'password123' } })).json();
    const courierHeaders = { authorization: `Bearer ${courierLogin.accessToken}` };
    // His number lives on his own profile, and he decides to share it.
    const profile = await request.patch(`${API}/restaurants/${restaurantId}/courier/profile`, {
      headers: courierHeaders, data: { phone: COURIER_PHONE, sharePhone: true },
    });
    expect(profile.ok()).toBe(true);
    const list = await (await request.get(`${API}/restaurants/${restaurantId}/couriers`, { headers })).json();
    courierUserId = (list.couriers ?? list)[0]?.userId;
    expect(courierUserId).toBeTruthy();
  });

  test('customer watches the steps move and gets courier links when out for delivery', async ({ page, request }) => {
    // place an order through the real checkout
    await page.goto(`/m/${slug}`);
    await page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]').click();
    await page.locator('div[role="dialog"] button:has-text("إتمام الطلب")').click();
    const dialog = page.locator('div[role="dialog"]');
    await dialog.locator('input').first().fill('محمد حسن');
    await dialog.locator('input[dir="ltr"]').fill('01012345678');
    await dialog.locator('textarea').first().fill('١٥ شارع التحرير');
    await dialog.locator('button:has-text("أكّد الطلب")').click();
    await expect(page.locator('text=تم استلام طلبك')).toBeVisible({ timeout: 15000 });

    // stepper shows the first step as current
    await expect(page.locator('text=اتبعت — بانتظار تأكيد المطعم')).toBeVisible();

    // find the order and walk it to OUT_FOR_DELIVERY with a courier
    const orders = await (await request.get(`${API}/restaurants/${restaurantId}/orders`, { headers })).json();
    const order = orders[0];
    for (const s of ['CONFIRMED', 'PREPARING', 'READY']) {
      const r = await request.patch(`${API}/restaurants/${restaurantId}/orders/${order.id}/status`, { headers, data: { status: s } });
      expect(r.ok(), `status ${s}`).toBe(true);
    }
    // the order is handed to a courier account, not to a typed name
    const courier = await request.patch(`${API}/restaurants/${restaurantId}/orders/${order.id}/courier-assignment`, {
      headers, data: { courierUserId },
    });
    expect(courier.ok(), await courier.text()).toBe(true);

    // customer refreshes: preparing step current, no courier card yet
    await page.locator('button:has-text("تحديث الحالة")').click();
    await expect(page.locator('text=طلبك جاهز')).toBeVisible();
    await expect(page.locator('text=المندوب في الطريق')).toBeHidden();

    // out for delivery: courier card with call + whatsapp links appears
    await request.patch(`${API}/restaurants/${restaurantId}/orders/${order.id}/status`, { headers, data: { status: 'OUT_FOR_DELIVERY' } });
    await page.locator('button:has-text("تحديث الحالة")').click();
    await expect(page.locator('text=طلبك في الطريق إليك')).toBeVisible();
    await expect(page.locator('text=المندوب في الطريق · كابتن سيد')).toBeVisible();
    const call = page.locator('a:has-text("اتصل بالمندوب")');
    await expect(call).toHaveAttribute('href', `tel:${COURIER_PHONE}`);
    const wa = page.locator('a:has-text("واتساب")');
    await expect(wa).toHaveAttribute('href', `https://wa.me/${COURIER_PHONE}`);
  });

  test('owner sees the assigned courier on the orders page and can deliver the order', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);

    // the out-for-delivery card carries the courier picker, the account chosen,
    // and the number that account chose to share
    const card = page.locator('article').first();
    await expect(card.getByLabel('حساب المندوب')).toHaveValue(courierUserId, { timeout: 15000 });
    await expect(card.locator(`a[href="tel:${COURIER_PHONE}"]`)).toBeVisible();
    // the "تم التسليم" action is available for the out-for-delivery order
    await expect(card.locator('button:has-text("تم التسليم")')).toBeVisible();
  });
});
