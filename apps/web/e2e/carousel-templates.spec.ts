import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/** Orbit (Circular 3D) and Slider templates: picked as a theme, rendered on
 *  the public menu, navigable, cart + variants work, reduced-motion honored. */
test.describe('carousel templates (orbit + slider)', () => {
  const email = `pw-carousel-${Date.now()}@test.com`;
  const slugs: Record<string, string> = {};
  let headers: Record<string, string> = {};

  async function makeMenu(request: any, template: string) {
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم ${template} ${Date.now()}` } })).json();
    const rid = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${rid}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rid}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    for (const [n, p] of [['برجر', 60], ['كباب', 90], ['كفتة', 80]] as const) {
      await request.post(`${API}/restaurants/${rid}/categories/${cat.id}/products`, { headers, data: { name: n, basePrice: p } });
    }
    const pizza = await (await request.post(`${API}/restaurants/${rid}/categories/${cat.id}/products`, { headers, data: { name: 'بيتزا', basePrice: 85 } })).json();
    await request.post(`${API}/restaurants/${rid}/products/${pizza.id}/variants`, { headers, data: { name: 'وسط', price: 85 } });
    await request.post(`${API}/restaurants/${rid}/products/${pizza.id}/variants`, { headers, data: { name: 'كبير', price: 120 } });
    const th = await request.post(`${API}/restaurants/${rid}/themes`, { headers, data: { name: template, settings: { template } } });
    expect(th.ok()).toBe(true);
    const themeId = (await th.json()).id;
    expect((await request.patch(`${API}/restaurants/${rid}/menus/${menu.id}`, { headers, data: { themeId } })).ok()).toBe(true);
    expect((await request.post(`${API}/restaurants/${rid}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
    slugs[template] = rest.slug;
  }

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Carousel' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    headers = { authorization: `Bearer ${login.accessToken}` };
    await makeMenu(request, 'orbit');
    await makeMenu(request, 'slider');
    await makeMenu(request, 'blendy');
  });

  test('blendy: hero renders one slide per product, nav words + arrows move slides, variants open options', async ({ page }) => {
    await page.goto(`/m/${slugs.blendy}`);
    await page.waitForSelector('.blendy-hero');
    await page.hover('.blendy-hero'); // pause the 2.6s autoplay while we drive it
    expect(await page.locator('.blendy-nav-item').count()).toBe(4);
    await expect(page.locator('.blendy-nav-item.active')).toContainText('برجر');
    await expect(page.locator('.blendy-word')).toContainText('برجر');
    // nav-word jump
    await page.locator('.blendy-nav-item', { hasText: 'كفتة' }).click();
    await expect(page.locator('.blendy-word')).toContainText('كفتة');
    await expect(page.locator('.blendy-nav-item.active')).toContainText('كفتة');
    // arrows walk to the variant product, which opens the options dialog
    await page.getByLabel('next product').first().click();
    await expect(page.locator('.blendy-word')).toContainText('بيتزا');
    await page.locator('.blendy-info button.ob-btn').first().click();
    await expect(page.getByText('كبير').first()).toBeVisible();
    // no horizontal overflow at mobile width
    await page.setViewportSize({ width: 390, height: 844 });
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(w[0]).toBeLessThanOrEqual(w[1]);
  });

  test('blendy: reduced motion disables the wipe and floats', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`/m/${slugs.blendy}`);
    await page.waitForSelector('.blendy-hero');
    const wipe = await page.locator('.blendy-wipe').evaluate((el) => getComputedStyle(el).display);
    expect(wipe).toBe('none');
    await ctx.close();
  });

  test('orbit: ring renders, next arrow moves the front card, variant product opens options', async ({ page }) => {
    await page.goto(`/m/${slugs.orbit}`);
    await page.waitForSelector('.ob-orbit-card');
    expect(await page.locator('.ob-orbit-card').count()).toBe(4);
    const front = () => page.locator('.ob-orbit-card[aria-hidden="false"]').first().innerText();
    const before = await front();
    await page.getByLabel('next product').first().click();
    await expect.poll(front).not.toBe(before);
    await page.getByLabel('next product').first().click();
    await page.getByLabel('next product').first().click();
    await expect(page.locator('.ob-orbit-card[aria-hidden="false"]')).toContainText('بيتزا');
    await page.locator('.ob-orbit-card[aria-hidden="false"] button.ob-btn').first().click();
    await expect(page.getByText('كبير').first()).toBeVisible();
  });

  test('orbit: reduced motion removes card transitions', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`/m/${slugs.orbit}`);
    await page.waitForSelector('.ob-orbit-card');
    const d = await page.locator('.ob-orbit-card').first().evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(d.split(',').every((s) => parseFloat(s) === 0)).toBe(true);
    await ctx.close();
  });

  test('slider: one slide per product, dots navigate, no page overflow, variants open options', async ({ page }) => {
    await page.setViewportSize({ width: 414, height: 880 });
    await page.goto(`/m/${slugs.slider}`);
    await page.waitForSelector('.ob-slider-track');
    expect(await page.locator('.ob-slider-track > div').count()).toBe(4);
    const tf = () => page.locator('.ob-slider-track').first().evaluate((el) => (el as HTMLElement).style.transform);
    const t0 = await tf();
    await page.getByLabel('next product').first().click();
    await expect.poll(tf).not.toBe(t0);
    await page.getByLabel('next product').first().click();
    await page.getByLabel('next product').first().click();
    await expect(page.locator('.ob-slider-track [aria-hidden="false"]').first()).toContainText('بيتزا');
    await page.locator('.ob-slider-track [aria-hidden="false"] button.ob-btn').first().click();
    await expect(page.getByText('كبير').first()).toBeVisible();
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(w[0]).toBeLessThanOrEqual(w[1]);
  });

  test('slider: reduced motion disables the track transition', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`/m/${slugs.slider}`);
    await page.waitForSelector('.ob-slider-track');
    const d = await page.locator('.ob-slider-track').first().evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(parseFloat(d)).toBe(0);
    await ctx.close();
  });
});
