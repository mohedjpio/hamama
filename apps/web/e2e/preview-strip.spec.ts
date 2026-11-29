import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/** Dashboard template picker: every template shows a LIVE animated preview
 *  (the real renderer, scaled down and inert), and the carousel templates
 *  advance on their own unless reduced motion is on. */
test.describe('template preview strip (dashboard picker)', () => {
  const email = `pw-preview-${Date.now()}@test.com`;
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Preview' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم المعاينة ${Date.now()}` } })).json();
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'برجر', basePrice: 60 } });
  });

  async function login(page: any) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
    await page.goto(`/dashboard/restaurants/${restaurantId}`);
    await page.waitForSelector('.ob-orbit-card, .ob-slider-track', { timeout: 20000 });
  }

  test('every template card carries a live, inert preview', async ({ page }) => {
    await login(page);
    const orbit = page.locator('button', { hasText: 'دائري 3D' });
    const slider = page.locator('button', { hasText: 'سلايدر' });
    await expect(orbit.locator('.ob-orbit-card').first()).toBeAttached();
    await expect(slider.locator('.ob-slider-track').first()).toBeAttached();
    // previews are hidden from assistive tech and not interactive
    await expect(orbit.locator('[aria-hidden][inert]').first()).toBeAttached();
    // classic list template renders a real mini menu too (sample data product)
    await page.locator('button', { hasText: 'كلاسيكي' }).scrollIntoViewIfNeeded();
    await expect(page.locator('button', { hasText: 'كلاسيكي' }).getByText('كباب حلبي').first()).toBeAttached();
  });

  test('slider preview auto-advances, orbit preview rotates', async ({ page }) => {
    await login(page);
    // auto-advance only runs while the preview is on screen
    await page.locator('button', { hasText: 'دائري 3D' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const track = page.locator('button', { hasText: 'سلايدر' }).locator('.ob-slider-track').first();
    const t0 = await track.evaluate((el) => (el as HTMLElement).style.transform);
    await expect.poll(() => track.evaluate((el) => (el as HTMLElement).style.transform), { timeout: 12000 }).not.toBe(t0);
    const front = () => page.locator('button', { hasText: 'دائري 3D' }).locator('.ob-orbit-card[aria-hidden="false"]').first().innerText();
    const f0 = await front();
    await expect.poll(front, { timeout: 12000 }).not.toBe(f0);
  });

  test('reduced motion: previews stay put', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await login(page);
    const track = page.locator('button', { hasText: 'سلايدر' }).locator('.ob-slider-track').first();
    const t0 = await track.evaluate((el) => (el as HTMLElement).style.transform);
    await page.waitForTimeout(8000);
    expect(await track.evaluate((el) => (el as HTMLElement).style.transform)).toBe(t0);
    const d = await page.locator('button', { hasText: 'دائري 3D' }).locator('.ob-orbit-card').first().evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(d.split(',').every((s) => parseFloat(s) === 0)).toBe(true);
    await ctx.close();
  });
});
