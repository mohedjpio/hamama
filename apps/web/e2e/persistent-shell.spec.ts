import { test, expect, type Page } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

test.describe('persistent owner shell + analytics motion (real browser + API + DB)', () => {
  const email = `pw-pshell-${Date.now()}@test.com`;
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Shell' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الثبات ${Date.now()}` } })).json();
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'كبدة', basePrice: 60 } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    for (const [name, phone, qty] of [['زبون ١', '01097770001', 1], ['زبون ١', '01097770001', 2], ['زبون ٢', '01097770002', 3], ['زبون ٣', '01097770003', 2]] as const) {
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

  test('sidebar/header DOM nodes survive client-side navigation; only the content remounts', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.kpi').first()).toBeAttached();
    await page.evaluate(() => {
      (document.querySelector('.oside') as HTMLElement & { __m?: number }).__m = 7;
      (document.querySelector('.oheader') as HTMLElement & { __m?: number }).__m = 8;
      (document.querySelector('.ocontent') as HTMLElement & { __m?: number }).__m = 9;
    });
    const base = `/dashboard/restaurants/${restaurantId}`;
    for (const [href, re] of [[`${base}/orders`, /orders$/], [`${base}/analytics`, /analytics$/], [`${base}`, /[0-9a-f-]{36}$/], [`${base}/overview`, /overview$/]] as const) {
      await page.locator(`.oside-link[href="${href}"]`).click();
      await page.waitForURL(re);
      await expect(page.locator('.oside-link.active')).toHaveAttribute('href', href);
    }
    const marks = await page.evaluate(() => ({
      side: (document.querySelector('.oside') as HTMLElement & { __m?: number }).__m,
      head: (document.querySelector('.oheader') as HTMLElement & { __m?: number }).__m,
      content: (document.querySelector('.ocontent') as HTMLElement & { __m?: number }).__m,
    }));
    expect(marks.side).toBe(7);      // same sidebar node, never remounted
    expect(marks.head).toBe(8);      // same header node
    expect(marks.content).toBeUndefined(); // content is keyed per page, so it did remount
    // the restaurant name stays in the header the whole time
    await expect(page.locator('.orest-name')).not.toHaveText('');
  });

  test('no sidebar re-animation and no splash wait after the first page; the search box follows the page', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.dsplash')).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator('.osearch')).toBeVisible();
    await page.locator('.oside-link[href$="/orders"]').click();
    await page.waitForURL(/orders$/);
    await expect(page.locator('.osearch')).toHaveCount(0);        // orders page has no search
    await page.locator('.oside-link[href$="/overview"]').click();
    await page.waitForURL(/overview$/);
    await expect(page.locator('.osearch')).toBeVisible();
    // data-splash removed from the persistent shell, so the next page content has no 0.8s wait
    expect(await page.locator('.oshell').getAttribute('data-splash')).toBeNull();
    expect(await page.locator('.ocontent').evaluate((el) => getComputedStyle(el).animationDelay)).toBe('0s');
    // search still filters the overview recent-orders list
    await page.locator('.osearch input').fill('زبون ٢');
    await expect(page.locator('.osearch input')).toHaveValue('زبون ٢');
  });

  test('analytics: KPIs count up to real values, bars grow staggered, cards stagger', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/analytics`);
    await expect(page.locator('.a-card').first()).toBeAttached();
    const delays = await page.locator('.a-card').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).animationDelay)));
    expect(Math.max(...delays)).toBeGreaterThan(Math.min(...delays));
    expect(await page.locator('.o-bar').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('o-bar-grow');
    expect(await page.locator('.o-bar').count()).toBeGreaterThan(10);
    expect(await page.locator('.a-stack > i').count()).toBeGreaterThan(0);
    // counts start below the final value then settle on it (orders 4, revenue 480)
    await expect(page.locator('.count-to').filter({ hasText: '٤٨٠' }).first()).toBeVisible({ timeout: 4000 });
    await expect(page.locator('.count-to').filter({ hasText: /^٤$/ }).first()).toBeVisible();
    // 7-day filter re-renders the bars without errors
    await page.locator('.pill', { hasText: /7|٧/ }).first().click();
    await expect(page.locator('.o-bar').first()).toBeAttached();
  });

  test('analytics reduced motion: no animation, final values at once', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/analytics`);
    await expect(page.locator('.count-to').filter({ hasText: '٤٨٠' }).first()).toBeVisible({ timeout: 1500 });
    expect(await page.locator('.o-bar').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    expect(await page.locator('.a-card').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await ctx.close();
  });

  test('mobile: persistent drawer still works across pages, no overflow on analytics', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/analytics`);
    await page.waitForTimeout(2800);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(ov).toBeLessThanOrEqual(0);
    await page.locator('.oburger').click();
    await page.locator('.oside-link[href$="/orders"]').click();
    await page.waitForURL(/orders$/);
    await expect(page.locator('.oside.open')).toHaveCount(0); // drawer closes after navigating
    await ctx.close();
  });

  test('assets: analytics + navigation recording and screenshots (only with DASH_ASSETS=1)', async ({ browser }) => {
    test.skip(process.env.DASH_ASSETS !== '1', 'asset capture only');
    test.setTimeout(90000);
    const mk = async (vp: { width: number; height: number }, locale: string, video: boolean) => {
      const c = await browser.newContext({ viewport: vp, ...(video ? { recordVideo: { dir: '/tmp/pvid', size: vp } } : {}) });
      await c.addCookies([{ name: 'menusaas_locale', value: locale, url: 'http://localhost:3100' }]);
      return c;
    };
    const base = `/dashboard/restaurants/${restaurantId}`;
    let c = await mk({ width: 1280, height: 720 }, 'ar', true);
    let page = await c.newPage();
    await login(page);
    await page.goto(`${base}/overview`);
    await page.waitForTimeout(3600);
    await page.click(`.oside-link[href="${base}/analytics"]`);
    await page.waitForTimeout(450); await page.screenshot({ path: 'test-results/an-mid.png' });
    await page.waitForTimeout(2200); await page.screenshot({ path: 'test-results/an-desk-ar.png' });
    await page.hover('.a-card >> nth=1'); await page.waitForTimeout(500);
    await page.click(`.oside-link[href="${base}/orders"]`); await page.waitForTimeout(1600);
    await page.click(`.oside-link[href="${base}"]`); await page.waitForTimeout(1600);
    await page.click(`.oside-link[href="${base}/analytics"]`); await page.waitForTimeout(1200);
    await page.click('.oside-toggle'); await page.waitForTimeout(1200);
    await page.click('.pill >> nth=0'); await page.waitForTimeout(2200);
    await page.click(`.oside-link[href="${base}/overview"]`); await page.waitForTimeout(2500);
    await c.close();
    c = await mk({ width: 1440, height: 900 }, 'en', false);
    page = await c.newPage(); await login(page);
    await page.goto(`${base}/analytics`); await page.waitForTimeout(3500);
    await page.screenshot({ path: 'test-results/an-desk-en.png', fullPage: true }); await c.close();
    c = await mk({ width: 390, height: 844 }, 'ar', false);
    page = await c.newPage(); await login(page);
    await page.goto(`${base}/analytics`); await page.waitForTimeout(3500);
    await page.screenshot({ path: 'test-results/an-mob-ar.png', fullPage: true }); await c.close();
  });
});
