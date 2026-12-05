import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * Regression: the builder's live-preview iframe mounts a full menu renderer
 * whose nav effects called scrollIntoView. scrollIntoView scrolls every
 * ancestor scroll container, including the builder page around the iframe,
 * so creating a menu flung the owner to the bottom of the page. The effects
 * are now skipped inside the preview iframe.
 */
test.describe('menu builder: live preview must not hijack page scroll', () => {
  const email = `pw-builder-scroll-${Date.now()}@test.com`;
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Builder Scroll' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم التمرير ${Date.now()}` } })).json();
    restaurantId = rest.id;
    // The QR test needs a menu to open; it makes its own here instead of
    // depending on the menu the first test creates through the UI.
    await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'منيو QR' } });
  });

  async function login(page: import('@playwright/test').Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  test('creating a menu keeps the builder page where the owner is', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}`);
    await page.getByRole('heading', { name: 'محرر المنيو' }).waitFor();

    const menuInput = page.getByPlaceholder('منيو جديد', { exact: true });
    await menuInput.scrollIntoViewIfNeeded();
    await menuInput.click();
    await page.keyboard.type('منيو الاختبار');
    // Where the owner is before the create. The page is tall enough that this
    // is not zero (the info card sits above the menus), so the guard below
    // compares before and after instead of expecting an absolute position.
    const before = await page.evaluate(() => window.scrollY);
    await page.locator('form', { has: menuInput }).getByRole('button').click();
    await page.getByText('الحالة: مسودة').waitFor();

    // the live-preview iframe mounts now and its renderer settles over the
    // next seconds; before the fix the page was at the bottom by this point
    await expect(page.locator('iframe[title]')).toHaveCount(1, { timeout: 15000 });
    await page.waitForTimeout(3500);
    const y = await page.evaluate(() => window.scrollY);
    expect(Math.abs(y - before), `page moved from ${before} to ${y} when the preview mounted`).toBeLessThan(40);
  });

  test('the QR image actually renders (CSP must allow the blob: object URL)', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}`);
    await page.getByRole('heading', { name: 'محرر المنيو' }).waitFor();
    await page.locator('.pill', { hasText: 'منيو QR' }).click();
    await page.getByRole('button', { name: 'رمز QR' }).click();
    const img = page.locator('img[alt="QR"]');
    await img.waitFor();
    await expect.poll(async () => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  });
});
