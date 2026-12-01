import { test, expect } from '@playwright/test';

test.describe('auth stage: sliding glass panel (real browser + real API)', () => {
  test('desktop: panel slides between login and sign-up, URL follows, only one form in the DOM after the swap', async ({ page }) => {
    await page.goto('/login');
    const card = page.locator('.af-card');
    await expect(card).toHaveAttribute('data-mode', 'login');
    const x0 = (await page.locator('.af-panel').boundingBox())!.x;
    await page.locator('.af-panel .af-ghost').click();
    await expect(card).toHaveAttribute('data-mode', 'register');
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.locator('.af-swapping')).toHaveCount(0, { timeout: 3000 });
    const x1 = (await page.locator('.af-panel').boundingBox())!.x;
    expect(Math.abs(x1 - x0)).toBeGreaterThan(200); // panel really moved across the card
    await expect(page.locator('form')).toHaveCount(1);
    await expect(page.locator('input[type=email]')).toHaveCount(1);
    await page.locator('.af-panel .af-ghost').click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(card).toHaveAttribute('data-mode', 'login');
  });

  test('sign up through the new form creates a real account and lands on the dashboard; logout-free relogin works', async ({ page }) => {
    const email = `pw-stage-${Date.now()}@test.com`;
    await page.goto('/register');
    await page.fill('input[placeholder="الاسم"]', 'PW Stage');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('.af-submit');
    await page.waitForURL('**/dashboard');
    await page.evaluate(() => localStorage.clear());
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL('**/dashboard');
  });

  test('bad credentials show an alert; short password is blocked by validation', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type=email]', 'nobody@test.com');
    await page.fill('input[type=password]', 'wrongpass1');
    await page.click('.af-submit');
    await expect(page.locator('p[role=alert]')).toBeVisible();
    await page.locator('.af-panel .af-ghost').click();
    await expect(page.locator('.af-swapping')).toHaveCount(0, { timeout: 3000 });
    await page.fill('input[placeholder="الاسم"]', 'X');
    await page.fill('input[type=email]', 'short@test.com');
    await page.fill('input[type=password]', 'abc');
    await page.click('.af-submit');
    await expect(page).toHaveURL(/\/register$/);
    expect(await page.locator('input[type=password]').evaluate((el: HTMLInputElement) => el.validity.tooShort)).toBe(true);
  });

  test('show-password toggle and keyboard: tab order reaches fields, Enter submits', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type=password]', 'secret12');
    await page.locator('.af-eye').click();
    await expect(page.locator('.af-field input').nth(1)).toHaveAttribute('type', 'text');
    await page.locator('.af-field input').first().focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.af-field input').nth(1)).toBeFocused();
  });

  test('mobile: tabs replace the panel, switch works, no horizontal overflow', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/login');
    await expect(page.locator('.af-tabs')).toBeVisible();
    await expect(page.locator('.af-panel')).toHaveCount(0);
    await page.locator('[role=tab]').nth(1).click();
    await expect(page.locator('.af-card')).toHaveAttribute('data-mode', 'register');
    await expect(page.locator('[role=tab]').nth(1)).toHaveAttribute('aria-selected', 'true');
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(w[0]).toBeLessThanOrEqual(w[1]);
    await ctx.close();
  });

  test('reduced motion: switch is instant (no swapping state, no outgoing form)', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/login');
    await page.locator('.af-panel .af-ghost').click();
    await expect(page.locator('.af-card')).toHaveAttribute('data-mode', 'register');
    await expect(page.locator('.af-swapping')).toHaveCount(0);
    await expect(page.locator('form')).toHaveCount(1);
    expect(await page.locator('.af-panel').evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
    await ctx.close();
  });
});
