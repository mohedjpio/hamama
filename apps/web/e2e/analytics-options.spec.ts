import { test, expect, Page } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';
// Every dish carries an add button; a dish with sizes or extras says
// "customize and add", a plain one says "add to cart". Both add the dish.
const ADD_BTN = 'button[aria-label="add to cart"], button[aria-label="customize and add"]';

/** Batch: options editor (variants/modifiers) + menu analytics wiring. */
test.describe('options editor + analytics (real browser + real API + real DB)', () => {
  // The guest menu records nothing for a crawler or a link previewer, and
  // Playwright's own UA says "HeadlessChrome". A real guest is a normal
  // browser, so the spec presents one; without this no event is ever sent.
  test.use({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
  const email = `pw-analytics-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Analytics' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم التحليلات ${Date.now()}` } })).json();
    slug = rest.slug; restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'برجر', basePrice: 60 } });
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  test('owner adds a size and an extra group from the dashboard UI', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}`);
    await page.locator('button', { hasText: 'الأحجام والإضافات' }).first().click();
    await page.getByLabel('اسم الحجم').fill('عائلي');
    await page.getByLabel('السعر').first().fill('220');
    await page.click('button:has-text("أضف حجم")');
    await expect(page.locator('li', { hasText: 'عائلي' }).first()).toBeVisible();
    await page.getByLabel('مجموعة إضافات جديدة').fill('إضافات');
    await page.click('button:has-text("أنشئ وأرفق")');
    await expect(page.getByText('إضافات').nth(1)).toBeVisible();
    await page.getByLabel('اسم الإضافة').first().fill('جبنة زيادة');
    await page.getByLabel('الزيادة').first().fill('20');
    await page.locator('button:text-is("أضف إضافة")').first().click();
    await expect(page.locator('li', { hasText: 'جبنة زيادة' }).first()).toBeVisible();
    // customer sees the options modal with the new size + extra
    await page.goto(`/m/${slug}`);
    await page.locator('button[aria-label="customize and add"]').first().click();
    await expect(page.getByText('عائلي').first()).toBeVisible();
    await expect(page.getByText('جبنة زيادة').first()).toBeVisible();
  });

  test('menu sends view + product events; builder preview sends none; QR URL marks scans', async ({ page }) => {
    const types: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/events')) types.push(JSON.parse(r.postData() ?? '{}').type);
    });
    await page.goto(`/m/${slug}`);
    await page.waitForSelector(ADD_BTN);
    await page.waitForTimeout(800);
    expect(types).toContain('view');
    expect(types).toContain('category_view');
    await page.locator(ADD_BTN).first().click();
    await page.waitForTimeout(800);
    expect(types).toContain('product_view');
    // builder live-preview (design override params) must not count as a customer
    types.length = 0;
    await page.goto(`/m/${slug}?template=classic`);
    await page.waitForTimeout(1500);
    expect(types).toHaveLength(0);
    // the QR landing URL (?ref=qr) is attributed as a scan, not a plain view
    types.length = 0;
    await page.goto(`/m/${slug}?ref=qr`);
    await page.waitForSelector(ADD_BTN);
    await page.waitForTimeout(800);
    expect(types).toContain('qr_scan');
    expect(types).not.toContain('view');
    // ...but the same source twice from this device in one day does not count
    // again: back to the plain menu, and nothing new is sent.
    types.length = 0;
    await page.goto(`/m/${slug}`);
    await page.waitForSelector(ADD_BTN);
    await page.waitForTimeout(800);
    expect(types).toHaveLength(0);
  });

  test('owner analytics page shows the events that just happened', async ({ page }) => {
    await login(page);
    await page.goto(`/m/${slug}`); // one more real view
    await page.waitForSelector(ADD_BTN);
    await page.goto(`/dashboard/restaurants/${restaurantId}/analytics`);
    await expect(page.getByText('مشاهدات المنيو').first()).toBeVisible();
    // totals card shows a non-zero view count
    const card = page.locator('.card', { hasText: 'مشاهدات المنيو' }).first();
    await expect(card).not.toContainText('٠');
  });
});
