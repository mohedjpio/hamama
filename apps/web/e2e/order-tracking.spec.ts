import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * Customer order tracking: the customer places an order and watches the
 * status steps move as the owner advances them; once the order is out for
 * delivery, the courier's call/WhatsApp links appear.
 */
test.describe('order tracking (real browser + real API + real DB)', () => {
  const email = `pw-track-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';
  let headers: Record<string, string> = {};

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Track' } });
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
    console.log('ORDERS LIST', JSON.stringify(orders).slice(0, 300));
    const order = orders[0];
    for (const s of ['CONFIRMED', 'PREPARING', 'READY']) {
      const r = await request.patch(`${API}/restaurants/${restaurantId}/orders/${order.id}/status`, { headers, data: { status: s } });
      if (!r.ok()) console.log('PATCH FAIL', s, r.status(), await r.text(), 'order:', JSON.stringify(order));
      expect(r.ok()).toBe(true);
    }
    const courier = await request.patch(`${API}/restaurants/${restaurantId}/orders/${order.id}/courier`, {
      headers, data: { name: 'كابتن سيد', phone: '01005556677' },
    });
    expect(courier.ok()).toBe(true);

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
    await expect(call).toHaveAttribute('href', 'tel:01005556677');
    const wa = page.locator('a:has-text("واتساب")');
    await expect(wa).toHaveAttribute('href', 'https://wa.me/01005556677');
  });

  test('owner sets the courier on the orders page and the status action exists', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);

    // the out-for-delivery order card shows the courier editor with saved values
    const card = page.locator('article').first();
    await expect(card.locator('input[dir="ltr"]')).toHaveValue('01005556677');
    // edit the courier name and save
    await card.locator('input[placeholder="اسم المندوب (اختياري)"]').fill('كابتن سيد محمود');
    await card.locator('button:has-text("حفظ المندوب")').click();
    await expect(page.locator('text=اتحفظ المندوب.')).toBeVisible();
    // the "تم التسليم" action is available for the out-for-delivery order
    await expect(card.locator('button:has-text("تم التسليم")')).toBeVisible();
  });
});
