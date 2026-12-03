import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const OUT = '/tmp/photo-shots';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();

// Screenshots only (not a regression test): customer tracking card + chat with a real courier portrait.
test('customer sees the courier photo (screenshots)', async ({ browser, request }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  const stamp = Date.now();
  const oe = `pw-ps-o-${stamp}@test.com`, ce = `pw-ps-c-${stamp}@test.com`;
  await request.post(`${API}/auth/register`, { data: { email: oe, password: 'password123', name: 'Owner' } });
  await request.post(`${API}/auth/register`, { data: { email: ce, password: 'password123', name: 'Karim Adel' } });
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: oe, password: 'password123' } })).json();
  const H = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `مطعم الصورة ${stamp}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: H, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أطباق' } })).json();
  await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: H, data: { name: 'كبسة لحم', basePrice: 180 } });
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: H });
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, ce, 'COURIER');
  const c = await (await request.post(`${API}/auth/login`, { data: { email: ce, password: 'password123' } })).json();
  const CH = { authorization: `Bearer ${c.accessToken}` };

  const up = await request.post(`${API}/restaurants/${rest.id}/courier/photo`, { headers: CH, multipart: { file: { name: 'p.jpg', mimeType: 'image/jpeg', buffer: readFileSync('/tmp/p1.jpg') } } });
  expect(up.status()).toBe(201);
  await request.patch(`${API}/restaurants/${rest.id}/courier/profile`, { headers: CH, data: { phone: '01005556677', sharePhone: true } });

  const customer = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const cp = await customer.newPage();
  await cp.goto(`/m/${rest.slug}`);
  await cp.locator('article', { hasText: 'كبسة لحم' }).first().locator('button[aria-label="add to cart"]').click();
  await cp.locator('div[role="dialog"] button:has-text("إتمام الطلب")').click();
  const dialog = cp.locator('div[role="dialog"]');
  await dialog.locator('input').first().fill('منى سعيد');
  await dialog.locator('input[dir="ltr"]').fill('01099887766');
  await dialog.locator('textarea').first().fill('١٢ شارع سعد زغلول، الإسكندرية');
  await dialog.locator('button:has-text("أكّد الطلب")').click();
  await expect(cp.locator('text=تم استلام طلبك')).toBeVisible({ timeout: 20000 });

  const order = (await (await request.get(`${API}/restaurants/${rest.id}/orders`, { headers: H })).json())[0];
  const patch = (u: string, data: object, h = H) => request.patch(`${API}/restaurants/${rest.id}/${u}`, { headers: h, data });
  for (const s of ['CONFIRMED', 'PREPARING', 'READY']) expect((await patch(`orders/${order.id}/status`, { status: s })).ok()).toBe(true);
  const staff = await (await request.get(`${API}/restaurants/${rest.id}/staff`, { headers: H })).json();
  const rows = Array.isArray(staff) ? staff : (staff.members ?? staff.staff ?? []);
  const cu = rows.find((m: { role: string }) => m.role === 'COURIER');
  expect((await patch(`orders/${order.id}/courier-assignment`, { courierUserId: cu.userId ?? cu.user?.id })).ok()).toBe(true);
  expect((await patch(`courier/orders/${order.id}/status`, { status: 'OUT_FOR_DELIVERY' }, CH)).ok()).toBe(true);
  await request.post(`${API}/restaurants/${rest.id}/courier/orders/${order.id}/chat`, { headers: CH, data: { text: 'أنا في الطريق، خمس دقايق وأكون عندك' } });

  const photo = cp.getByTestId('courier-photo');
  await expect(photo).toBeVisible({ timeout: 30000 });
  await expect(cp.locator('.order-chat').first().locator('text=خمس دقايق')).toBeVisible({ timeout: 20000 });
  expect(await photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await cp.locator('.order-chat img').first().waitFor({ timeout: 10000 });
  await cp.waitForTimeout(1000);
  await photo.scrollIntoViewIfNeeded();
  await cp.screenshot({ path: `${OUT}/customer-desktop-tracking.png` });
  await cp.locator('.order-chat').first().scrollIntoViewIfNeeded();
  await cp.screenshot({ path: `${OUT}/customer-desktop-chat.png` });

  // same page, phone viewport (the tracking state lives in the page, so no reload)
  await cp.setViewportSize({ width: 390, height: 844 });
  await cp.waitForTimeout(1200);
  await photo.scrollIntoViewIfNeeded();
  await cp.waitForTimeout(600);
  await cp.screenshot({ path: `${OUT}/customer-phone-tracking.png` });
  await cp.locator('.order-chat').first().scrollIntoViewIfNeeded();
  await cp.waitForTimeout(800);
  await cp.screenshot({ path: `${OUT}/customer-phone-chat.png` });
});
