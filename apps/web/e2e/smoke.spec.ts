import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * Full journey through the real stack: register via API, build a menu via
 * the dashboard page in a browser, publish, and view the public menu as a
 * customer (RTL, mobile viewport).
 */
test.describe('menu journey (real browser + real API + real DB)', () => {
  const email = `pw-${Date.now()}@test.com`;
  let restaurantId = '';
  let slug = '';

  test('marketing pages render with security headers', async ({ page }) => {
    const res = await page.goto('/welcome');
    expect(res).not.toBeNull();
    const headers = res!.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    await expect(page.locator('h1')).toContainText('قوائم طعام');
    for (const p of ['/', '/features', '/pricing', '/faq', '/contact']) {
      await page.goto(p);
      await expect(page.locator('h1')).toBeVisible();
    }
  });

  test('owner builds and publishes a menu; customer views it on mobile RTL', async ({ page, request }) => {
    // Arrange via API (faster and more stable than clicking through forms)
    await request.post(`${API}/auth/register`, {
      data: { email, password: 'password123', name: 'PW Owner' },
    });
    const login = await request.post(`${API}/auth/login`, {
      data: { email, password: 'password123' },
    });
    expect(login.ok()).toBe(true);
    const { accessToken } = await login.json();
    const headers = { authorization: `Bearer ${accessToken}` };

    const restRes = await request.post(`${API}/restaurants`, {
      headers, data: { name: `مطعم المتصفح ${Date.now()}` }, // unique: the dev DB keeps data between runs
    });
    expect(restRes.ok()).toBe(true);
    const rest = await restRes.json();
    restaurantId = rest.id;
    slug = rest.slug;

    // Act through the real dashboard UI
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL('**/dashboard');
    await expect(page.locator('text=مطعم المتصفح')).toBeVisible();

    await page.goto(`/dashboard/restaurants/${restaurantId}`);
    await page.fill('input[placeholder="منيو جديد"]', 'منيو الغداء');
    await page.click('button:has-text("+")');
    await expect(page.locator('button:has-text("منيو الغداء")')).toBeVisible();

    await page.fill('input[placeholder^="قسم جديد"]', 'وجبات');
    await page.click('form:has(input[placeholder^="قسم جديد"]) >> button:has-text("+")');
    await expect(page.locator('button:has-text("وجبات")')).toBeVisible();

    await page.fill('input[placeholder^="اسم المنتج"]', 'كشري');
    await page.fill('input[placeholder="السعر"]', '35');
    await page.click('button:has-text("إضافة")');
    await expect(page.locator('text=كشري')).toBeVisible();

    await page.click('button:has-text("نشر")');
    await expect(page.locator('text=الحالة: منشور')).toBeVisible();

    // Customer view: mobile viewport, RTL, no auth
    const ctx = await page.context().browser()!.newContext({
      viewport: { width: 390, height: 844 },
      locale: 'ar-EG',
    });
    const mobile = await ctx.newPage();
    await mobile.goto(`/m/${slug}`);
    await expect(mobile.locator('body > main[dir]')).toHaveAttribute('dir', 'rtl');
    await expect(mobile.locator('h1')).toContainText('مطعم المتصفح');
    await expect(mobile.locator('text=كشري')).toBeVisible();
    await expect(mobile.locator('text=وجبات')).toBeVisible();
    await ctx.close();
  });

  test('admin console: a non-admin sees the access error, not data', async ({ page, request }) => {
    const email = `pw-admin-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW' } });
    const login = await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } });
    const { accessToken } = await login.json();
    await page.addInitScript((t) => { localStorage.setItem('accessToken', t); document.cookie = 'accessToken=' + t + '; path=/; samesite=lax'; }, accessToken);
    await page.goto('/admin');
    await expect(page.getByText('ليس مدير منصة')).toBeVisible();
  });

  test('public menu of unknown slug shows not-found', async ({ page }) => {
    const res = await page.goto('/m/definitely-not-a-real-slug');
    expect(res?.status()).toBe(404);
  });
});
