import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();

/** The manager's mute switches on an order's chat, clicked in a real browser. */
test('a manager mutes and unmutes one side of the chat', async ({ page, request }) => {
  const stamp = Date.now();
  const ownerEmail = `pw-mute-o-${stamp}@test.com`;
  const courierEmail = `pw-mute-c-${stamp}@test.com`;
  for (const e of [ownerEmail, courierEmail]) {
    await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW' } });
  }
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
  const H = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `مطعم الكتم ${stamp}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: H, data: { name: 'م' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أ' } })).json();
  const prod = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: H, data: { name: 'كبسة', basePrice: 90 } })).json();
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: H });
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, courierEmail, 'COURIER');
  const courier = await (await request.get(`${API}/restaurants/${rest.id}/couriers`, { headers: H })).json();
  const placed = await (await request.post(`${API}/public/menus/${rest.slug}/orders`, {
    data: { type: 'DELIVERY', customerName: 'منى', customerPhone: '01099887766', customerAddress: '١٢ شارع', items: [{ productId: prod.id, quantity: 1 }] },
  })).json();
  for (const s of ['CONFIRMED', 'PREPARING', 'READY']) {
    expect((await request.patch(`${API}/restaurants/${rest.id}/orders/${placed.id}/status`, { headers: H, data: { status: s } })).ok()).toBe(true);
  }
  await request.patch(`${API}/restaurants/${rest.id}/orders/${placed.id}/courier-assignment`, { headers: H, data: { courierUserId: courier[0].userId } });

  await page.addInitScript(([a, r]) => { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); }, [owner.accessToken, owner.refreshToken]);
  await page.goto(`/dashboard/restaurants/${rest.id}/orders`);
  await expect(page.locator(`text=#${placed.orderNumber}`).first()).toBeVisible({ timeout: 20000 });

  await page.locator('button:has-text("محادثة")').first().click();
  const muteCustomer = page.locator('button:has-text("إيقاف رسائل العميل")').first();
  await expect(muteCustomer).toBeVisible({ timeout: 15000 });
  await expect(muteCustomer).toHaveAttribute('aria-pressed', 'false');
  await muteCustomer.click();
  await expect(muteCustomer).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 });

  const token = (await (await request.get(`${API}/public/menus/${rest.slug}/orders/${placed.orderNumber}?phone=01099887766`)).json()).chatToken;
  const refused = await request.post(`${API}/public/order-chat/${token}`, { data: { text: 'أنا تحت' } });
  expect(refused.status()).toBe(400);

  await muteCustomer.click();
  await expect(muteCustomer).toHaveAttribute('aria-pressed', 'false', { timeout: 15000 });
  const accepted = await request.post(`${API}/public/order-chat/${token}`, { data: { text: 'أنا تحت' } });
  expect(accepted.ok()).toBe(true);
});
