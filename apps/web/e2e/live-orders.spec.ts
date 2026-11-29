import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/** Batch: live order notifications (SSE stream + toast + live badge). */
test.describe('live order notifications (real browser + real API + real DB)', () => {
  const email = `pw-notify-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';
  let productId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Notify' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الإشعارات ${Date.now()}` } })).json();
    slug = rest.slug; restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'فراخ', basePrice: 90 } })).json();
    productId = prod.id;
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
  });

  test('orders page streams a new order live: badge, toast, card without reload', async ({ page, request }) => {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    // stream connected
    await expect(page.getByText('مباشر')).toBeVisible({ timeout: 10000 });
    // a customer order lands with no reload
    const placed = await request.post(`${API}/public/menus/${slug}/orders`, {
      data: { type: 'PICKUP', customerName: 'زبون البث المباشر', customerPhone: '01066655544', items: [{ productId, quantity: 1 }] },
    });
    expect(placed.ok()).toBe(true);
    await expect(page.getByText('طلب جديد من زبون البث المباشر')).toBeVisible({ timeout: 8000 });
    await expect(page.getByText('زبون البث المباشر').nth(1)).toBeVisible();
  });

  test('the stream endpoint rejects anonymous callers', async ({ request }) => {
    const res = await request.get(`${API}/restaurants/${restaurantId}/orders/stream`);
    expect(res.status()).toBe(401);
  });
});
