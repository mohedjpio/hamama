import { test, expect, type Page } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';
const ASSETS = process.env.DASH_ASSETS === '1';

test.describe('owner dashboard motion (real browser + real API + real DB)', () => {
  const email = `pw-dmotion-${Date.now()}@test.com`;
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Motion' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الحركة ${Date.now()}` } })).json();
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'كبدة', basePrice: 60 } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    for (const [name, phone, qty] of [['زبون ١', '01097760001', 1], ['زبون ١', '01097760001', 2], ['زبون ٢', '01097760002', 3], ['زبون ٣', '01097760003', 2]] as const) {
      await request.post(`${API}/public/menus/${rest.slug}/orders`, {
        data: { type: 'PICKUP', customerName: name, customerPhone: phone, items: [{ productId: prod.id, quantity: qty }] },
      });
    }
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('.af-submit');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  test('first view plays the splash once per session; cards enter staggered; numbers count up to the real values', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.dsplash')).toBeVisible();
    expect(await page.locator('.dsplash').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    // staggered: later cards have a larger animation delay than earlier ones
    await expect(page.locator('.kpi').first()).toBeAttached();
    const delays = await page.locator('.kpi').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).animationDelay)));
    expect(delays[3]).toBeGreaterThan(delays[0]);
    expect(await page.locator('.o-bar').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('o-bar-grow');
    // count-up ends on the real revenue (4 orders = 480) and the splash is gone
    await expect(page.locator('.kpi-value').nth(1)).toContainText('٤٨٠');
    await expect(page.locator('.dsplash')).toHaveCount(0, { timeout: 4000 });
    // second view in the same session: no splash
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(page.locator('.oside')).toBeVisible();
    await expect(page.locator('.dsplash')).toHaveCount(0);
  });

  test('reduced motion: no splash, no entrance animation, final numbers immediately', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.kpi-value').nth(1)).toContainText('٤٨٠', { timeout: 1500 });
    await expect(page.locator('.dsplash')).toHaveCount(0);
    expect(await page.locator('.kpi').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await ctx.close();
  });

  test('mobile: no horizontal overflow with the splash and entrance', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await page.waitForTimeout(2800);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(w[0]).toBeLessThanOrEqual(w[1]);
    await ctx.close();
  });

  test('sidebar rail: collapses to icons, expands back, persists, tooltip shows, keyboard works, RTL side correct', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    const side = page.locator('.oside');
    await expect(side).toBeVisible();
    const w0 = (await side.boundingBox())!.width;
    expect(w0).toBeGreaterThan(200);
    // Arabic: the sidebar sits on the right edge
    const box = (await side.boundingBox())!;
    expect(box.x + box.width).toBeGreaterThan(1200);
    const toggle = page.locator('.oside-toggle');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '1');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(async () => (await side.boundingBox())!.width, { timeout: 3000 }).toBeLessThan(90);
    // labels are collapsed, link still has its accessible name, tooltip appears on hover
    const orders = page.locator('.oside-link[data-tip="الطلبات"]');
    await expect(orders).toHaveAccessibleName(/الطلبات/);
    await orders.hover();
    await expect.poll(async () => orders.evaluate((el) => getComputedStyle(el, '::after').opacity)).toBe('1');
    // persisted across a reload
    await page.reload();
    await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '1');
    await page.locator('.oside-toggle').click();
    await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '0');
    await expect.poll(async () => (await page.locator('.oside').boundingBox())!.width, { timeout: 3000 }).toBeGreaterThan(200);
    // new-order badge on the orders link
    await expect(page.locator('.oside-link[data-tip="الطلبات"] .oside-badge')).toHaveText('4');
    await expect(page.locator('.oside-upgrade')).toHaveAttribute('href', new RegExp('/dashboard/restaurants/[0-9a-f-]+/billing$'));
  });

  test('mobile: sidebar stays a drawer (toggle hidden, burger opens it)', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.oside-toggle')).toBeHidden();
    await page.locator('.oburger').click();
    await expect(page.locator('.oside.open')).toBeVisible();
    await expect(page.locator('.oside-lbl').first()).toBeVisible();
    await ctx.close();
  });

  test('assets: screenshots and recording (only with DASH_ASSETS=1)', async ({ browser }) => {
    test.skip(!ASSETS, 'asset capture only');
    test.setTimeout(90000);
    const mk = async (vp: { width: number; height: number }, locale: string, video: boolean) => {
      const c = await browser.newContext({ viewport: vp, ...(video ? { recordVideo: { dir: '/tmp/dvid', size: vp } } : {}) });
      await c.addCookies([{ name: 'menusaas_locale', value: locale, url: 'http://localhost:3100' }]);
      return c;
    };
    // desktop AR with recording: login -> splash -> entrance -> navigate to orders and back
    let c = await mk({ width: 1280, height: 720 }, 'ar', true);
    let page = await c.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await page.waitForTimeout(700); await page.screenshot({ path: 'test-results/dash-splash-mid.png' });
    await page.waitForTimeout(500); await page.screenshot({ path: 'test-results/dash-enter-mid.png' });
    await page.waitForTimeout(3200); await page.screenshot({ path: 'test-results/dash-desk-ar.png' });
    await page.hover('.kpi >> nth=1'); await page.waitForTimeout(500);
    await page.click('.oside-link:has-text("الطلبات")'); await page.waitForTimeout(1800);
    await page.click('.oside-link:has-text("لوحة التحكم")'); await page.waitForTimeout(2500);
    await page.click('.oside-toggle'); await page.waitForTimeout(250); await page.screenshot({ path: 'test-results/dash-rail-mid.png' });
    await page.waitForTimeout(900); await page.screenshot({ path: 'test-results/dash-rail-collapsed.png' });
    await page.hover('.oside-link >> nth=1'); await page.waitForTimeout(500); await page.screenshot({ path: 'test-results/dash-rail-tooltip.png' });
    await page.click('.oside-toggle'); await page.waitForTimeout(1500);
    await c.close();
    c = await mk({ width: 1440, height: 900 }, 'en', false);
    page = await c.newPage(); await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`); await page.waitForTimeout(4000);
    await page.screenshot({ path: 'test-results/dash-desk-en.png' }); await c.close();
    c = await mk({ width: 390, height: 844 }, 'ar', false);
    page = await c.newPage(); await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`); await page.waitForTimeout(4000);
    await page.screenshot({ path: 'test-results/dash-mob-ar.png', fullPage: true }); await c.close();
  });
});
