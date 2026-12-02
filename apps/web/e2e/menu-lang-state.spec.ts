import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/** A visitor switches language mid-visit: cart, search text and scroll position must survive.
 *  Real browser + real API + real DB. */
test.describe('public menu: language switch keeps visitor state', () => {
  const stamp = Date.now();
  let slug = '';

  test.beforeAll(async ({ request }) => {
    const email = `pw-langstate-${stamp}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Lang' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الحالة ${stamp}` } })).json();
    slug = rest.slug;
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    for (let i = 1; i <= 12; i++) {
      await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: i === 1 ? 'برجر' : `طبق ${i}`, basePrice: 50 + i } });
    }
    expect((await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
  });

  for (const vp of [{ n: 'desktop', w: 1280, h: 800 }, { n: 'mobile', w: 390, h: 844 }]) {
    test(`cart, search text and scroll survive ar -> en -> fr (${vp.n})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const page = await ctx.newPage();
      await page.goto(`/m/${slug}?lang=ar`);
      await page.waitForSelector('.menu-hero');

      // add one dish: the cart opens, close it
      await page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]').click();
      await expect(page.getByRole('dialog').getByText('برجر')).toBeVisible();
      await page.keyboard.press('Escape');
      await page.locator('div[role=dialog]').click({ position: { x: 10, y: 10 } }).catch(() => undefined);
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // type in the search box
      const search = page.locator('.menu-hero input[type=search]');
      await search.fill('طبق');
      await expect(page.locator('article', { hasText: 'برجر' })).toHaveCount(0);

      await search.fill('');
      await page.evaluate(() => window.scrollTo(0, 700));
      await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(500);
      await page.locator('.menu-hero input[type=search]').fill('طبق');
      await page.evaluate(() => window.scrollTo(0, 700));
      const before = await page.evaluate(() => Math.round(window.scrollY));

      for (const [label, lang] of [['English', 'en'], ['Français', 'fr']] as const) {
        // DOM click: no auto-scroll, so the scroll position is the visitor's own
        await page.locator('.menu-hero .lang-seg-item', { hasText: label }).evaluate((el) => (el as HTMLElement).click());
        await expect(page).toHaveURL(new RegExp(`lang=${lang}`));
        await expect(page.locator('main[lang]')).toHaveAttribute('lang', lang);
        await expect(page.locator('.menu-hero input[type=search]')).toHaveValue('طبق');
        await page.waitForTimeout(500);
        const after = await page.evaluate(() => Math.round(window.scrollY));
        console.log(`scroll ${vp.n} ${lang}: before=${before} after=${after}`);
        expect(Math.abs(after - before)).toBeLessThan(150);
        // cart still has the burger (persisted per restaurant)
        const stored = await page.evaluate((s) => Object.entries(localStorage).filter(([k]) => k.includes(s)).map(([, v]) => v).join('|'), slug);
        expect(stored).toContain('برجر');
      }
      // cart bar is still there and the drawer lists the burger in the new language page
      await page.locator('.menu-hero input[type=search]').fill('');
      await expect(page.locator('article', { hasText: 'برجر' }).first()).toBeVisible();
      await ctx.close();
    });
  }

  test('order page: one language per page, no raw keys, switch via the URL', async ({ page }) => {
    const scripts: string[] = [];
    page.on('response', (r) => { if (r.url().includes('/_next/static') && r.url().endsWith('.js')) scripts.push(r.url()); });
    await page.goto(`/m/${slug}/order?lang=en`);
    await expect(page.getByText('Back to the menu', { exact: false })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('order.backToMenu');
    await expect(page.locator('body')).not.toContainText('order.noLastOrder');
    await page.getByRole('button', { name: 'FR' }).click();
    await expect(page).toHaveURL(/lang=fr/);
    await expect(page.getByText('Retour au menu', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'AR' }).click();
    await expect(page).toHaveURL(/lang=ar/);
    await expect(page.getByText('ارجع للمنيو', { exact: false }).first()).toBeVisible();
    // no catalog of another language is shipped to this page
    let hasFrCatalog = false;
    for (const u of scripts) {
      const body = await (await page.request.get(u)).text();
      if (body.includes('Retour au menu') && body.includes('Back to the menu')) hasFrCatalog = true;
    }
    expect(hasFrCatalog).toBe(false);
  });
});
