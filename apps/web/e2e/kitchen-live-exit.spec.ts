import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();

/**
 * The kitchen screen drops a ticket as soon as the cashier moves the order
 * out of the kitchen's scope (out for delivery / delivered), pushed over the
 * stream, not on the 20s poll.
 */
test('kitchen ticket leaves the screen live when the order goes out for delivery', async ({ page, request }) => {
  const stamp = Date.now();
  const ownerEmail = `pw-kx-o-${stamp}@test.com`, kitchenEmail = `pw-kx-k-${stamp}@test.com`;
  for (const e of [ownerEmail, kitchenEmail]) await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW' } });
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
  const H = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `مطعم المطبخ ${stamp}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: H, data: { name: 'م' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أ' } })).json();
  const prod = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: H, data: { name: 'كبسة', basePrice: 95 } })).json();
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: H });
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, kitchenEmail, 'KITCHEN');
  const kit = await (await request.post(`${API}/auth/login`, { data: { email: kitchenEmail, password: 'password123' } })).json();
  const placed = await (await request.post(`${API}/public/menus/${rest.slug}/orders`, {
    data: { type: 'DELIVERY', customerName: 'زبون', customerPhone: '01011112222', customerAddress: '5 شارع الاختبار', items: [{ productId: prod.id, quantity: 1 }] },
  })).json();
  const setStatus = (status: string) => request.patch(`${API}/restaurants/${rest.id}/orders/${placed.id}/status`, { headers: H, data: { status } });

  await page.addInitScript(([a, r]) => { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); }, [kit.accessToken, kit.refreshToken]);
  await page.goto(`/dashboard/restaurants/${rest.id}/kitchen`);
  await expect(page.getByText('مباشر')).toBeVisible({ timeout: 10000 });

  expect((await setStatus('CONFIRMED')).ok()).toBe(true);
  const ticket = page.locator('article.ticket', { hasText: `#${placed.orderNumber}` });
  await expect(ticket).toBeVisible({ timeout: 8000 });
  expect((await setStatus('PREPARING')).ok()).toBe(true);
  expect((await setStatus('READY')).ok()).toBe(true);
  await expect(ticket).toBeVisible();

  // Well inside the 20s poll window: only the pushed event can explain this.
  expect((await setStatus('OUT_FOR_DELIVERY')).ok()).toBe(true);
  await expect(ticket).toHaveCount(0, { timeout: 6000 });
});
