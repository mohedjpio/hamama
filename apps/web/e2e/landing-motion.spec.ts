import { test, expect } from '@playwright/test';

test.describe('landing motion (real browser)', () => {
  test('ticker animates, cards reveal on scroll, no horizontal overflow on mobile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/');
    const track = page.locator('.ticker-track');
    await expect(track).toBeVisible();
    const name = await track.evaluate((el) => getComputedStyle(el).animationName);
    expect(name).toBe('ticker');
    const card = page.locator('.spot-card').first();
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('xpath=..')).toHaveClass(/reveal-in/);
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(w[0]).toBeLessThanOrEqual(w[1]);
    await ctx.close();
  });

  test('prefers-reduced-motion: content visible immediately, ticker and aurora static', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('.spot-card').first()).toBeVisible();
    const op = await page.locator('.reveal').first().evaluate((el) => getComputedStyle(el).opacity);
    expect(op).toBe('1');
    expect(await page.locator('.ticker-track').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    expect(await page.locator('.aurora-blob').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await ctx.close();
  });
});
