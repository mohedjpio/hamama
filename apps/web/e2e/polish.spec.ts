import { test, expect, type Page } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

test.describe('auth card pages, sidebar search, orders motion (real browser + API + DB)', () => {
  const email = `pw-polish-${Date.now()}@test.com`;
  let restaurantId = ''; let slug = ''; let productId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Polish' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم اللمسات ${Date.now()}` } })).json();
    restaurantId = rest.id; slug = rest.slug;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'كبدة', basePrice: 60 } })).json();
    productId = prod.id;
    await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    await request.post(`${API}/public/menus/${slug}/orders`, {
      data: { type: 'PICKUP', customerName: 'زبون أول', customerPhone: '01097780001', items: [{ productId, quantity: 1 }] },
    });
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('.af-submit');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  for (const path of ['/forgot-password', '/reset-password?token=abc', '/verify-email']) {
    test(`${path}: glass card on the auth stage, badge + band, no overflow on mobile`, async ({ browser }) => {
      for (const vp of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
        const ctx = await browser.newContext({ viewport: vp });
        const page = await ctx.newPage();
        await page.goto(path);
        await expect(page.locator('.auth-stage .af-solo .af-solo-band')).toBeVisible();
        await expect(page.locator('.af-solo-badge svg')).toBeVisible();
        await expect(page.locator('.af-solo h1.af-title')).toBeVisible();
        const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(ov).toBeLessThanOrEqual(0);
        await ctx.close();
      }
    });
  }

  test('sidebar search filters links, Enter opens the first match, Escape clears, collapsed icon expands + focuses', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.oside-search')).toBeVisible();
    const input = page.locator('.oside-search-input');
    const before = await page.locator('.oside-link').count();
    await input.fill('التحليلات');
    await expect(page.locator('.oside-link')).toHaveCount(1);
    await input.fill('zzzz');
    await expect(page.locator('.oside-nomatch')).toBeVisible();
    await input.fill('التحليلات');
    await input.press('Enter');
    await page.waitForURL(/analytics$/);
    await expect(input).toHaveValue('');
    await expect(page.locator('.oside-link')).toHaveCount(before);
    await input.fill('abc'); await input.press('Escape');
    await expect(input).toHaveValue('');
    // collapsed: only the icon shows; clicking it expands the rail and focuses the input
    await page.locator('.oside-toggle').click();
    await expect.poll(async () => (await page.locator('.oside').boundingBox())!.width).toBeLessThan(90);
    await page.locator('.oside-search-btn').click();
    await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '0');
    await expect(input).toBeFocused();
  });

  test('orders: first load staggers, a newly arrived order slides in highlighted; reduced motion has none', async ({ page, request }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(page.locator('.o-order')).toHaveCount(1);
    expect(await page.locator('.o-order').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('o-card');
    await expect(page.locator('.o-order-new')).toHaveCount(0);
    await request.post(`${API}/public/menus/${slug}/orders`, {
      data: { type: 'PICKUP', customerName: 'زبون ثان', customerPhone: '01097780002', items: [{ productId, quantity: 2 }] },
    });
    await expect(page.locator('.o-order')).toHaveCount(2, { timeout: 30000 });
    await expect(page.locator('.o-order-new')).toHaveCount(1);
    expect(await page.locator('.o-order-new').evaluate((el) => getComputedStyle(el).animationName)).toContain('o-order-in');
  });

  test('orders + builder reduced motion: no animations', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(page.locator('.o-order').first()).toBeVisible();
    expect(await page.locator('.o-order').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await ctx.close();
  });

  test('assets (only with DASH_ASSETS=1)', async ({ browser, request }) => {
    test.skip(process.env.DASH_ASSETS !== '1', 'asset capture only');
    test.setTimeout(100000);
    const mk = async (vp: { width: number; height: number }, locale: string, video: boolean) => {
      const c = await browser.newContext({ viewport: vp, ...(video ? { recordVideo: { dir: '/tmp/qvid', size: vp } } : {}) });
      await c.addCookies([{ name: 'menusaas_locale', value: locale, url: 'http://localhost:3100' }]);
      return c;
    };
    let c = await mk({ width: 1280, height: 720 }, 'ar', true);
    let page = await c.newPage();
    await page.goto('/forgot-password'); await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/p-forgot-ar.png' });
    await page.fill('input[type=email]', 'someone@example.com'); await page.click('.af-submit'); await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/p-forgot-sent.png' });
    await page.goto('/reset-password?token=abc'); await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/p-reset-ar.png' });
    await page.goto('/verify-email'); await page.waitForTimeout(1200);
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`); await page.waitForTimeout(3600);
    await page.locator('.oside-search-input').click(); await page.keyboard.type('الط', { delay: 120 }); await page.waitForTimeout(700);
    await page.screenshot({ path: 'test-results/p-sidesearch.png' });
    await page.keyboard.press('Enter'); await page.waitForTimeout(1800);
    await request.post(`${API}/public/menus/${slug}/orders`, {
      data: { type: 'PICKUP', customerName: 'زبون جديد', customerPhone: '01097780009', items: [{ productId, quantity: 3 }] },
    });
    await page.waitForSelector('.o-order-new', { timeout: 30000 }); await page.waitForTimeout(350);
    await page.screenshot({ path: 'test-results/p-order-slide.png' });
    await page.waitForTimeout(2500);
    await page.locator('.oside-toggle').click(); await page.waitForTimeout(900);
    await page.locator('.oside-search-btn').click(); await page.waitForTimeout(1500);
    await c.close();
    c = await mk({ width: 390, height: 844 }, 'ar', false);
    page = await c.newPage(); await page.goto('/forgot-password'); await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/p-forgot-mob.png' }); await c.close();
  });
});
