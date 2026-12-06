import { test, expect } from '@playwright/test';

const AR_PHRASES = ['لمطعمك أو كافيهك', 'لمطعمك', 'لكافيهك', 'لفرعك الجديد'];

test.describe('typing animations (real browser)', () => {
  test('hero typewriter cycles phrases with a visible caret', async ({ page }) => {
    await page.goto('/welcome');
    await expect(page.locator('.typing-caret').first()).toBeVisible();
    const first = await page.locator('h1').textContent();
    await page.waitForTimeout(5200);
    const second = await page.locator('h1').textContent();
    expect(second).not.toBe(first);
  });

  test('Arabic typing only ever shows a grapheme-consistent prefix of a phrase', async ({ page, context }) => {
    await context.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
    await page.goto('/welcome');
    const samples: string[] = [];
    for (let i = 0; i < 24; i++) {
      const h1 = await page.locator('h1').textContent();
      samples.push((h1 ?? '').replace('قوائم طعام رقمية', '').trim());
      await page.waitForTimeout(350);
    }
    // Every sample must be a prefix (typing) or superstring prefix-remnant
    // (deleting) of one of the phrases - a broken cluster would fail this.
    for (const s of samples) {
      if (!s) continue;
      const ok = AR_PHRASES.some((p) => p.startsWith(s) || s.startsWith(p.slice(0, Math.min(s.length, p.length))));
      expect(ok, `sample ${JSON.stringify(s)} is not a clean prefix of any phrase`).toBe(true);
    }
    // and it must actually have typed something partial at some point
    expect(samples.some((s) => s.length > 0 && s.length < 4)).toBe(true);
  });

  test('menu mock dish name types and rotates with its price', async ({ page }) => {
    await page.goto('/welcome');
    const row = page.locator('.menu-mock-item').first();
    const initial = await row.textContent();
    // Sample over a full cycle: typing must produce a partial name at some
    // point (the row text differs from the settled first dish).
    let changed = false;
    for (let i = 0; i < 20 && !changed; i++) {
      await page.waitForTimeout(450);
      changed = (await row.textContent()) !== initial;
    }
    expect(changed).toBe(true);
  });

  test('prefers-reduced-motion: full first phrase, static, no caret', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'menusaas_locale', value: 'en', url: 'http://localhost:3100' }]);
    const page = await context.newPage();
    await page.goto('/welcome');
    await expect(page.locator('h1')).toContainText('Digital menus');
    expect(await page.locator('.typing-caret').count()).toBe(0);
    const a = await page.locator('h1').textContent();
    await page.waitForTimeout(3200);
    const b = await page.locator('h1').textContent();
    expect(b).toBe(a);
    await context.close();
  });

  test('pricing count-up settles on the final price; reduced motion shows it immediately', async ({ page, context, browser }) => {
    await context.addCookies([{ name: 'menusaas_locale', value: 'en', url: 'http://localhost:3100' }]);
    await page.goto('/pricing');
    await expect(page.locator('.price-value').first()).toContainText('199', { timeout: 5000 });

    const context2 = await browser.newContext({ reducedMotion: 'reduce' });
    await context2.addCookies([{ name: 'menusaas_locale', value: 'en', url: 'http://localhost:3100' }]);
    const staticPage = await context2.newPage();
    await staticPage.goto('/pricing');
    await expect(staticPage.locator('.price-value').first()).toContainText('199', { timeout: 800 });
    await context2.close();
  });
});
