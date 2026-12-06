import { test, expect } from '@playwright/test';

test.describe('landing motion (real browser)', () => {
  test('ticker animates, cards reveal on scroll, no horizontal overflow on mobile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/welcome');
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
    await page.goto('/welcome');
    await expect(page.locator('.spot-card').first()).toBeVisible();
    const op = await page.locator('.reveal').first().evaluate((el) => getComputedStyle(el).opacity);
    expect(op).toBe('1');
    expect(await page.locator('.ticker-track').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    expect(await page.locator('.aurora-blob').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await ctx.close();
  });

  test('v2: stats count up, titles split-reveal, chips float, progress bar moves, dish never duplicates', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto('/welcome');
    expect(await page.locator('.float-chip-in').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('chip-bob');
    await page.locator('.stats').scrollIntoViewIfNeeded();
    await expect(page.locator('.stat-num').first()).not.toHaveText('');
    await page.locator('.split-title').first().scrollIntoViewIfNeeded();
    await expect(page.locator('.split-title').first()).toHaveClass(/split-in/);
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(300);
    const sx = await page.locator('.scroll-progress-bar').evaluate((el) => el.style.transform);
    expect(sx).not.toBe('scaleX(0)');
    await page.evaluate(() => window.scrollTo(0, 0));
    // sample rows for ~14s: the typed row must never equal another row
    for (let k = 0; k < 35; k++) {
      const rows = await page.locator('.menu-mock-item > span:first-child').allInnerTexts();
      const first = rows[0].trim();
      if (first) expect(rows.slice(1).map((r) => r.trim())).not.toContain(first);
      await page.waitForTimeout(400);
    }
    await ctx.close();
  });

  test('v2 reduced motion: titles visible, chips static', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/welcome');
    expect(await page.locator('.split-word').first().evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    expect(await page.locator('.float-chip-in').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await ctx.close();
  });
});
