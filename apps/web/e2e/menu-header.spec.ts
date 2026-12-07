import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/** Public menu header: identity hero, segmented language switch, dish search,
 *  sticky topbar with cart entry. */
test.describe('public menu header', () => {
  const email = `pw-header-${Date.now()}@test.com`;
  let headers: Record<string, string> = {};
  let slug = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Header' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم هيدر ${Date.now()}` } })).json();
    slug = rest.slug;
    await request.patch(`${API}/restaurants/${rest.id}`, { headers, data: { prepMinutes: 25 } });
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    for (const [n, p] of [['برجر', 60], ['بيتزا', 85], ['كباب', 90], ['كفتة', 80], ['شاورما', 70], ['فتة', 65]] as const) {
      await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: n, basePrice: p } });
    }
    const th = await request.post(`${API}/restaurants/${rest.id}/themes`, { headers, data: { name: 'classic', settings: { template: 'classic' } } });
    const themeId = (await th.json()).id;
    await request.patch(`${API}/restaurants/${rest.id}/menus/${menu.id}`, { headers, data: { themeId } });
    await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  });

  test('hero renders identity + meta chips + segmented language switch', async ({ page }) => {
    await page.goto(`/m/${slug}`);
    await page.waitForSelector('.menu-hero');
    await expect(page.locator('.menu-hero h1')).toContainText('مطعم هيدر');
    await expect(page.locator('.menu-hero-chip').first()).toBeVisible();
    await expect(page.locator('.menu-hero .lang-seg-item.active')).toContainText('عربي');
    // switch to English: same control updates + URL carries ?lang=en
    await page.locator('.menu-hero .lang-seg-item', { hasText: 'English' }).click();
    await expect(page).toHaveURL(/lang=en/);
    await expect(page.locator('.menu-hero .lang-seg-item.active')).toContainText('English');
  });

  test('search filters products and hides empty categories', async ({ page }) => {
    await page.goto(`/m/${slug}`);
    await page.waitForSelector('.menu-hero-search input');
    await page.locator('.menu-hero-search input').fill('بيتزا');
    await expect(page.getByText('بيتزا').first()).toBeVisible();
    await expect(page.getByText('برجر')).toHaveCount(0);
    await page.locator('.menu-hero-search input').fill('غيرموجود');
    await expect(page.getByText('بيتزا')).toHaveCount(0);
  });

  test('sticky topbar slides in on scroll with name + cart entry with badge', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/m/${slug}`);
    await page.waitForSelector('.menu-hero');
    const bar = page.locator('.menu-topbar');
    await expect(bar).not.toHaveClass(/visible/);
    // Playwright's wheel is fire-and-forget: it does not confirm the event was
    // delivered or that the page moved. Re-issue it until the hero has actually
    // scrolled out of view - the condition the bar reacts to (MenuRenderer: a
    // 1px sentinel above the hero, IntersectionObserver) - so the assertion
    // below tests the bar and not whether a single wheel event landed.
    await expect.poll(async () => {
      await page.mouse.wheel(0, 900);
      return page.evaluate(() => {
        const hero = document.querySelector('.menu-hero');
        return hero ? Math.round(hero.getBoundingClientRect().top) : 0;
      });
    }, { timeout: 5000, message: 'the page never scrolled the hero out of view' }).toBeLessThan(0);
    await expect(bar).toHaveClass(/visible/);
    await expect(bar).toContainText('مطعم هيدر');
    // add to cart, then the badge counts it
    await page.getByLabel('add to cart').last().click(); // last = stays in view, no scroll-up that would hide the bar
    await expect(page.locator('.menu-cart-badge')).toHaveText('1');
    await expect(bar).toHaveClass(/visible/);
    // the cart drawer auto-opens on add - close it via its close button
    await expect(page.locator('[role="dialog"]')).toContainText('فتة');
    await page.getByRole('button', { name: 'close' }).click();
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    // now the topbar cart entry reopens it
    await page.locator('.menu-cart-btn').click();
    await expect(page.locator('[role="dialog"]')).toContainText('فتة');
  });
});
