import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';
// 1x1 warm-pixel PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNsaGj4DwAFhAJ/2eF5VAAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Public-menu soul layer: entrance motion, drifting line art, sticky category
 * nav, photo lightbox, and a fully static reduced-motion experience.
 */
test.describe('public menu soul (real browser + real API + real DB)', () => {
  let slug = '';

  test.beforeAll(async ({ request }) => {
    const email = `pw-soul-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Soul' } });
    const login = await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } });
    const { accessToken } = await login.json();
    const headers = { authorization: `Bearer ${accessToken}` };

    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الروح ${Date.now()}` } })).json();
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    for (const cat of ['أطباق رئيسية', 'حلويات']) {
      const c = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: cat } })).json();
      for (let i = 1; i <= 6; i++) { // 12 items total: tall enough to scroll on a phone viewport
        const p = await (await request.post(`${API}/restaurants/${rest.id}/categories/${c.id}/products`, { headers, data: { name: `${cat} صنف ${i}`, basePrice: 100 } })).json();
        const up = await request.post(`${API}/restaurants/${rest.id}/uploads?kind=product`, {
          headers, multipart: { file: { name: 'dish.png', mimeType: 'image/png', buffer: PNG } },
        });
        expect(up.ok()).toBe(true);
        const { url } = await up.json();
        const img = await request.post(`${API}/restaurants/${rest.id}/products/${p.id}/images`, { headers, data: { url, altText: 'صورة طبق' } });
        expect(img.ok()).toBe(true);
      }
    }
    const pub = await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);
    slug = rest.slug;
  });

  test('entrance motion + drifting line art are present', async ({ page }) => {
    await page.goto(`/m/${slug}`);
    await expect(page.locator('.menu-soul-art .soul-shape')).toHaveCount(3);
    const anims = await page.evaluate(() => ({
      header: getComputedStyle(document.querySelector('.menu-soul header')!).animationName,
      section: getComputedStyle(document.querySelector('.menu-soul section')!).animationName,
      shape: getComputedStyle(document.querySelector('.menu-soul-art .soul-shape')!).animationName,
    }));
    expect(anims.header).toBe('menu-pop');
    expect(anims.section).toBe('menu-rise');
    expect(anims.shape).toContain('soul-drift');
  });

  test('sticky category nav pins just below the topbar while scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/m/${slug}`);
    const nav = page.locator('.menu-cat-nav');
    await expect(nav.locator('.menu-cat-chip')).toHaveCount(2);
    const scrolled = await page.evaluate(() => { window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }); return window.scrollY; });
    expect(scrolled).toBeGreaterThan(300); // the page must actually scroll for this test to mean anything
    await page.waitForTimeout(300);
    const box = await nav.boundingBox();
    // pins directly under the 50px sticky topbar (was top: 0 before the menu header batch)
    expect(box!.y).toBeGreaterThanOrEqual(48);
    expect(box!.y).toBeLessThanOrEqual(52);
  });

  test('photo lightbox opens full-viewport and closes on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/m/${slug}`);
    await page.locator('img.menu-zoomable').first().click();
    const lb = page.locator('.menu-lightbox');
    await expect(lb).toBeVisible();
    const box = await lb.boundingBox();
    expect(box!.width).toBe(390);
    expect(box!.height).toBe(844);
    await page.keyboard.press('Escape');
    await expect(lb).toHaveCount(0);
  });

  test('reduced motion: static page, art still drawn, no smooth scroll', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`/m/${slug}`);
    await expect(page.locator('.menu-soul-art .soul-shape')).toHaveCount(3);
    const anims = await page.evaluate(() => ({
      section: getComputedStyle(document.querySelector('.menu-soul section')!).animationName,
      shape: getComputedStyle(document.querySelector('.menu-soul-art .soul-shape')!).animationName,
      scroll: getComputedStyle(document.documentElement).scrollBehavior,
    }));
    expect(anims.section).toBe('none');
    expect(anims.shape).toBe('none');
    expect(anims.scroll).toBe('auto');
    const glowAnim = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.theme-glow > span')!).animationName);
    expect(glowAnim).toBe('none'); // glow pools stay put under reduced motion
    await ctx.close();
  });

  test('ambient theme glow: accent-tinted pools drift behind the menu', async ({ page }) => {
    await page.goto(`/m/${slug}`);
    await expect(page.locator('.theme-glow > span')).toHaveCount(3);
    const glow = await page.evaluate(() => {
      const el = document.querySelector('.theme-glow > span')!;
      const cs = getComputedStyle(el);
      return { anim: cs.animationName, bg: cs.backgroundImage };
    });
    expect(glow.anim).toBe('glow-drift-a');
    expect(glow.bg).toContain('radial-gradient');
    // computed style serializes color-mix() to a resolved color(); 0.16 alpha
    // proves the accent mix made it through
    expect(glow.bg).toMatch(/color\(srgb [\d.]+ [\d.]+ [\d.]+ \/ 0\.38\)/);
    await page.waitForTimeout(900); // entrance animation settles before the shot
    await page.screenshot({ path: 'test-results/glow-1-menu-desktop.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'test-results/glow-2-menu-mobile.png', fullPage: true });

    // sticky topbar over the glow: it should read as tinted glass, not a flat slab
    await page.locator('#cat-' + 'dummy').count(); // no-op keep context
    await page.evaluate(() => document.querySelector('section[id^="cat-"]')?.scrollIntoView());
    await page.waitForTimeout(700); // topbar slides in + entrance settles
    await expect(page.locator('.menu-topbar.visible')).toBeVisible();
    await page.screenshot({ path: 'test-results/glow-5-topbar-mobile.png' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/glow-6-topbar-desktop.png' });
  });

  test('glow follows each theme: dark + oriental template previews', async ({ page }) => {
    // ?template= is the supported owner-preview path (no save needed)
    await page.goto(`/m/${slug}?template=modern-dark`);
    await expect(page.locator('.theme-glow > span')).toHaveCount(3);
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'test-results/glow-3-menu-dark.png' });
    await page.goto(`/m/${slug}?template=oriental`);
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'test-results/glow-4-menu-oriental.png' });
  });
});
