import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('the courier sets and removes their own photo, with type and size checks', async ({ page, request }) => {
  const stamp = Date.now();
  const ownerEmail = `pw-cp-o-${stamp}@test.com`;
  const courierEmail = `pw-cp-c-${stamp}@test.com`;
  for (const e of [ownerEmail, courierEmail]) await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW' } });
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
  const rest = await (await request.post(`${API}/restaurants`, { headers: { authorization: `Bearer ${owner.accessToken}` }, data: { name: `مطعم الصورة ${stamp}` } })).json();
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, courierEmail, 'COURIER');
  const c = await (await request.post(`${API}/auth/login`, { data: { email: courierEmail, password: 'password123' } })).json();

  await page.addInitScript(([a, r]) => { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); localStorage.setItem('locale', 'ar'); }, [c.accessToken, c.refreshToken]);
  await page.goto(`/dashboard/restaurants/${rest.id}/courier`);
  await page.locator('button[role="tab"]').nth(2).click();
  const input = page.getByTestId('courier-photo-input');

  await input.setInputFiles({ name: 'x.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
  await expect(page.locator('text=JPG أو PNG أو WebP').last()).toBeVisible();

  await input.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('text=الصورة اتحفظت')).toBeVisible({ timeout: 15000 });
  const prof = await (await request.get(`${API}/restaurants/${rest.id}/courier/profile`, { headers: { authorization: `Bearer ${c.accessToken}` } })).json();
  expect(prof.photoUrl).toMatch(/^\/uploads\/.+\.png$/);
  const img = page.locator('header.c-top img');
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  // the owner cannot use the courier-only endpoint
  const forbid = await request.post(`${API}/restaurants/${rest.id}/courier/photo`, { headers: { authorization: `Bearer ${owner.accessToken}` }, multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: PNG } } });
  expect(forbid.status()).toBe(403);

  await page.getByRole('button', { name: 'امسح الصورة' }).click();
  await expect(page.locator('text=الصورة اتمسحت')).toBeVisible();
  expect((await (await request.get(`${API}/restaurants/${rest.id}/courier/profile`, { headers: { authorization: `Bearer ${c.accessToken}` } })).json()).photoUrl).toBeNull();
});
