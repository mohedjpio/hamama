import { test, chromium, expect, type APIRequestContext } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

/**
 * The four screens stage 3 reorganises, photographed the same way every time so
 * "before" and "after" can be compared side by side. Only runs with SHOTS=<dir>:
 *
 *   SHOTS=/downloads/stage3-before npx playwright test e2e/stage3-visual.spec.ts
 *
 * It seeds a restaurant that has something on every screen - a published menu,
 * orders in different states, a discount preset and a discount already given -
 * because an empty dashboard hides exactly the layout a refactor can break.
 */
const API = 'http://localhost:3001/api/v1';
const OUT = process.env.SHOTS ?? '';
const upgrade = (id: string) =>
  execFileSync(process.execPath, [path.resolve(__dirname, 'upgrade-plan.mjs'), id, 'pro'], {
    env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' }, stdio: 'pipe',
  });

async function seed(request: APIRequestContext) {
  const email = `pw-stage3-${Date.now()}@test.com`;
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'Stage Three' } });
  const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  const headers = { authorization: `Bearer ${login.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الحمامة ${Date.now()}` } })).json();
  upgrade(rest.id);

  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const p = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: `طبق ${i + 1}`, basePrice: 60 + i * 15 } })).json();
    ids.push(p.id);
  }
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  await request.post(`${API}/restaurants/${rest.id}/delivery-zones`, { headers, data: { name: 'سموحة', fee: 15, minOrder: 50, etaMinutes: 35 } });
  await request.post(`${API}/restaurants/${rest.id}/discount-presets`, { headers, data: { name: 'خصم الموظفين', kind: 'PERCENT', value: 10 } });

  for (let i = 0; i < 5; i++) {
    await request.post(`${API}/public/menus/${rest.slug}/orders`, {
      data: {
        type: i % 2 ? 'DELIVERY' : 'PICKUP',
        customerName: `زبون ${i + 1}`,
        customerPhone: `010977810${i}`,
        ...(i % 2 ? { customerAddress: 'شارع ٩، سموحة' } : {}),
        items: [{ productId: ids[i % ids.length], quantity: 1 + (i % 3) }],
      },
    });
  }
  // One order with a discount on it, so the discounts screen has a row to show.
  const list = await (await request.get(`${API}/restaurants/${rest.id}/orders`, { headers })).json();
  const first = (Array.isArray(list) ? list : list.items ?? [])[0];
  if (first) {
    await request.post(`${API}/restaurants/${rest.id}/orders/${first.id}/discount`, {
      headers, data: { kind: 'PERCENT', value: 10, reason: 'افتتاح' },
    });
  }
  return { login, rest };
}

test('stage 3 screens', async ({ request }) => {
  test.skip(!OUT, 'SHOTS only');
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  const { login, rest } = await seed(request);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG', timezoneId: 'Africa/Cairo' });
  await ctx.addInitScript(([a, r]) => {
    try { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); } catch { /* storage unavailable */ }
  }, [login.accessToken, login.refreshToken]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  const screens: [string, string, string][] = [
    ['settings', `/dashboard/restaurants/${rest.id}`, '[data-testid="location-settings"]'],
    ['orders', `/dashboard/restaurants/${rest.id}/orders`, 'main'],
    ['analytics', `/dashboard/restaurants/${rest.id}/analytics`, 'main'],
    ['discounts', `/dashboard/restaurants/${rest.id}/discounts`, 'main'],
  ];
  for (const [name, url, ready] of screens) {
    await page.goto('http://localhost:3100' + url);
    await expect(page.locator(ready).first()).toBeVisible({ timeout: 30_000 });
    // One beat for the first fetch to land, then the picture.
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  }
  expect(errors, `page errors: ${errors.join(' | ')}`).toHaveLength(0);
  await ctx.close();
  await browser.close();
});
