import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const RUN = Date.now();
const DB = { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) =>
  execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB, stdio: 'pipe' });

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', 'password123');
  await page.click('button:has-text("دخول")');
  await page.waitForURL(/dashboard/, { timeout: 20000 });
}

/**
 * The currency analysis lives in its own sidebar tab, next to التحليلات.
 * Owner and manager see the tab and the section; a cashier hitting the URL
 * directly gets the same refusal the other money screens give.
 */
test.describe.serial('currency tab (real browser + API + DB)', () => {
  const ownerEmail = `pw-cur-owner-${RUN}@test.com`;
  const managerEmail = `pw-cur-manager-${RUN}@test.com`;
  const cashierEmail = `pw-cur-cashier-${RUN}@test.com`;
  let restaurantId = '';
  let slug = '';

  test.beforeAll(async ({ request }) => {
    for (const email of [ownerEmail, managerEmail, cashierEmail]) {
      await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Currency' } });
    }
    const token = (await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json()).accessToken as string;
    const H = { authorization: `Bearer ${token}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `عملات ${RUN}` } })).json();
    restaurantId = rest.id;
    slug = rest.slug;
    script('upgrade-plan.mjs', restaurantId, 'pro');
    script('add-member.mjs', restaurantId, managerEmail, 'MANAGER');
    script('add-member.mjs', restaurantId, cashierEmail, 'CASHIER');

    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers: H, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers: H, data: { name: 'كبسة', basePrice: 150 } })).json();
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers: H })).ok()).toBe(true);

    const order = async () => {
      const r = await request.post(`${API}/public/menus/${slug}/orders`, {
        data: { type: 'PICKUP', customerName: 'منى', customerPhone: '01099887766', items: [{ productId: prod.id, quantity: 1 }] },
      });
      expect(r.ok()).toBe(true);
    };
    await order();
    await order();
    // The owner changes the currency; the orders already taken keep theirs.
    expect((await request.patch(`${API}/restaurants/${restaurantId}`, { headers: H, data: { currency: 'SAR' } })).ok()).toBe(true);
    await order();
  });

  test('owner sees the tab next to التحليلات and the section renders', async ({ page }) => {
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/currencies`);
    const tab = page.locator(`a[href="/dashboard/restaurants/${restaurantId}/currencies"]`);
    await expect(tab).toBeVisible({ timeout: 20000 });
    await expect(tab).toHaveText(/تحليل وعملات/);
    const section = page.locator('[data-testid="currency-breakdown"]');
    await expect(section).toBeVisible({ timeout: 20000 });
    // Two currencies of real orders: one line each, never added together.
    await expect(page.locator('.currency-line')).toHaveCount(2);
    await expect(page.locator('.currency-line[data-currency="EGP"]')).toContainText('EGP');
    await expect(page.locator('.currency-line[data-currency="SAR"]')).toContainText('SAR');
    // The dashboard plays a 1.7s opening splash; the shot is of the page, not the splash.
    await page.waitForSelector('.dsplash', { state: 'detached', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.screenshot({ path: '/downloads/currency-tab-owner.png' });
  });

  test('the overview page no longer carries the section', async ({ page }) => {
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('h1')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-testid="currency-breakdown"]')).toHaveCount(0);
  });

  test('manager sees the tab and the section', async ({ page }) => {
    await login(page, managerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    const tab = page.locator(`a[href="/dashboard/restaurants/${restaurantId}/currencies"]`);
    await expect(tab).toBeVisible({ timeout: 20000 });
    await tab.click();
    await expect(page.locator('[data-testid="currency-breakdown"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.currency-line')).toHaveCount(2);
  });

  test('a cashier is refused the route and never sees the tab', async ({ page }) => {
    await login(page, cashierEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(page.locator(`a[href="/dashboard/restaurants/${restaurantId}/currencies"]`)).toHaveCount(0);
    await page.goto(`/dashboard/restaurants/${restaurantId}/currencies`);
    await expect(page.locator('[data-testid="not-allowed"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-testid="currency-breakdown"]')).toHaveCount(0);
  });
});
