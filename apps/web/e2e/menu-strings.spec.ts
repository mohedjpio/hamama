import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';
const AR = 'دوّر على أكلة…', EN = 'Search dishes…', FR = 'Rechercher un plat…';

/** The public menu ships ONE language's strings (server-picked, Arabic fallback resolved).
 *  Real browser + real API + real DB. */
test.describe('public menu strings: one language per page', () => {
  const stamp = Date.now();
  let slugAr = ''; let slugEn = '';

  async function makeRestaurant(request: import('@playwright/test').APIRequestContext, email: string, locale: string) {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Strings' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم لغات ${locale} ${stamp}` } })).json();
    const pr = await request.patch(`${API}/restaurants/${rest.id}`, { headers, data: { locale } });
    expect(pr.ok()).toBe(true);
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: 'برجر', basePrice: 60 } });
    await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
    return rest.slug as string;
  }
  test.beforeAll(async ({ request }) => {
    slugAr = await makeRestaurant(request, `pw-str-ar-${stamp}@test.com`, 'ar');
    slugEn = await makeRestaurant(request, `pw-str-en-${stamp}@test.com`, 'en');
  });

  const placeholder = (page: import('@playwright/test').Page) => page.locator('input[placeholder]').first().getAttribute('placeholder');

  test('ar is RTL, en and fr are LTR, each with its own strings', async ({ page }) => {
    for (const [lang, dir, want] of [['ar', 'rtl', AR], ['en', 'ltr', EN], ['fr', 'ltr', FR]] as const) {
      await page.goto(`/m/${slugAr}?lang=${lang}`);
      await page.waitForSelector('.menu-hero');
      await expect(page.locator('main[lang]')).toHaveAttribute('dir', dir);
      await expect(page.locator('main[lang]')).toHaveAttribute('lang', lang);
      expect(await placeholder(page)).toBe(want);
    }
  });

  test('fallback: restaurant default language when ?lang is missing or invalid', async ({ page }) => {
    await page.goto(`/m/${slugEn}`);
    await page.waitForSelector('.menu-hero');
    expect(await placeholder(page)).toBe(EN);
    await page.goto(`/m/${slugEn}?lang=xx`);
    await page.waitForSelector('.menu-hero');
    expect(await placeholder(page)).toBe(EN);
    await page.goto(`/m/${slugAr}?lang=xx`);
    await page.waitForSelector('.menu-hero');
    expect(await placeholder(page)).toBe(AR);
    await expect(page.locator('main[lang]')).toHaveAttribute('dir', 'rtl');
  });

  test('switching language in the page swaps the strings and direction', async ({ page }) => {
    await page.goto(`/m/${slugAr}`);
    await page.waitForSelector('.menu-hero');
    expect(await placeholder(page)).toBe(AR);
    await page.locator('.menu-hero .lang-seg-item', { hasText: 'English' }).click();
    await expect(page).toHaveURL(/lang=en/);
    await expect.poll(() => placeholder(page)).toBe(EN);
    await expect(page.locator('main[lang]')).toHaveAttribute('dir', 'ltr');
    await page.locator('.menu-hero .lang-seg-item', { hasText: 'Français' }).click();
    await expect.poll(() => placeholder(page)).toBe(FR);
    await page.locator('.menu-hero .lang-seg-item', { hasText: 'عربي' }).click();
    await expect.poll(() => placeholder(page)).toBe(AR);
    await expect(page.locator('main[lang]')).toHaveAttribute('dir', 'rtl');
  });

  test('the Arabic page carries no English or French menu strings (HTML or JS)', async ({ page }) => {
    const bodies: string[] = [];
    page.on('response', async (r) => {
      if (r.url().includes('/_next/static/') && r.url().endsWith('.js')) bodies.push(await r.text().catch(() => ''));
    });
    const html = await (await page.request.get(`/m/${slugAr}?lang=ar`)).text();
    await page.goto(`/m/${slugAr}?lang=ar`, { waitUntil: 'networkidle' });
    expect(bodies.length).toBeGreaterThan(3);
    for (const other of [EN, FR]) {
      expect(html).not.toContain(other);
      expect(bodies.join('\n')).not.toContain(other);
    }
    expect(html).toContain(AR);
  });
});
