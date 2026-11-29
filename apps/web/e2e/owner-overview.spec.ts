import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/** Batch: Dribbble-style owner dashboard (overview) with real data only. */
test.describe('owner overview dashboard (real browser + real API + real DB)', () => {
  const email = `pw-overview-${Date.now()}@test.com`;
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Overview' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم النظرة ${Date.now()}` } })).json();
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'كبدة', basePrice: 60 } })).json();
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
    // 3 orders: one returning customer (same phone twice) + one new
    for (const [name, phone, qty] of [['زبون عايد', '01098760001', 1], ['زبون عايد', '01098760001', 1], ['زبون جديد', '01098760002', 2]] as const) {
      const res = await request.post(`${API}/public/menus/${rest.slug}/orders`, {
        data: { type: 'PICKUP', customerName: name, customerPhone: phone, items: [{ productId: prod.id, quantity: qty }] },
      });
      expect(res.ok()).toBe(true);
    }
  });

  async function login(page: import('@playwright/test').Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  test('sidebar, KPI cards, revenue chart, donut, today card, customers and recent orders all render from real data', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);

    // sidebar navigation
    await expect(page.locator('.oside-link', { hasText: 'لوحة التحكم' }).first()).toBeVisible();
    await expect(page.locator('.oside-link', { hasText: 'الطلبات' })).toBeVisible();
    await expect(page.locator('.oside-link', { hasText: 'التحليلات' })).toBeVisible();

    // KPI cards
    await expect(page.locator('.kpi-label', { hasText: 'إجمالي الطلبات' })).toBeVisible();
    await expect(page.locator('.kpi-label', { hasText: 'متوسط الطلب' })).toBeVisible();
    await expect(page.locator('.kpi-label', { hasText: 'زيارات المنيو' })).toBeVisible();
    // revenue KPI = 4 x 60 = 240
    await expect(page.getByText('٢٤٠٫٠٠ ج.م.').or(page.getByText('٢٤٠ ج.م.')).first()).toBeVisible();

    // revenue chart + donut (status breakdown: 3 NEW)
    await expect(page.getByText('إجمالي الإيراد')).toBeVisible();
    await expect(page.locator('svg[role="img"][aria-label="الأداء"]')).toBeVisible();
    await expect(page.getByText('جديد · ٣')).toBeVisible();

    // today card
    await expect(page.getByText('طلبات النهاردة')).toBeVisible();

    // dashboard header: translucent glass over the page, not a flat slab
    const headerBg = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('.oheader')!);
      const wk = (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter;
      return { bg: cs.backgroundColor,
        bf: cs.getPropertyValue('backdrop-filter'),
        wkbf: cs.getPropertyValue('-webkit-backdrop-filter'),
        blur: [cs.getPropertyValue('backdrop-filter'), cs.getPropertyValue('-webkit-backdrop-filter')].filter((v) => v && v !== 'none') };
    });
    // computed style serializes color-mix() to color(srgb ... / 0.82): the
    // alpha channel is what proves the header is translucent, not a flat slab
    expect(headerBg.bg).toMatch(/\/ 0\.82\)$/);
    expect(headerBg.blur.length).toBeGreaterThan(0);
    await page.screenshot({ path: '/downloads/glow-7-dashboard-header.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByText('طلبات النهاردة')).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/downloads/glow-8-dashboard-header-mobile.png' });

    // customers block: 2 unique, 1 returning
    await expect(page.getByText('عملاؤك')).toBeVisible();
    await expect(page.getByText('عميل مختلف')).toBeVisible();
    await expect(page.getByText('عايد تاني: ١')).toBeVisible();

    // reports block links to the full analytics report
    await expect(page.getByText('آخر التقارير')).toBeVisible();
    await expect(page.locator('a', { hasText: 'افتح التحليلات' })).toBeVisible();

    // recent orders list shows both customers with totals
    await expect(page.getByText('أحدث الطلبات')).toBeVisible();
    await expect(page.locator('.order-row', { hasText: 'زبون عايد' }).first()).toBeVisible();
    await expect(page.locator('.order-row', { hasText: 'زبون جديد' }).first()).toBeVisible();
  });

  test('header search filters the recent orders list', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.order-row')).toHaveCount(3);
    await page.fill('input[aria-label*="دوّر"]', 'جديد');
    await expect(page.locator('.order-row')).toHaveCount(1);
    await expect(page.locator('.order-row', { hasText: 'زبون جديد' })).toBeVisible();
    await page.fill('input[aria-label*="دوّر"]', '01098760001');
    await expect(page.locator('.order-row')).toHaveCount(2);
  });
});
