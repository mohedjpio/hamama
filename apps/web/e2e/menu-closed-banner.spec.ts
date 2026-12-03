import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * Closed banner on the public menu: while outside opening hours the menu
 * shows a localized banner with the next opening time, add-to-cart is
 * disabled, and browsing stays allowed. Reopening clears it.
 */
test.describe('closed banner (real browser + real API + real DB)', () => {
  const email = `pw-closed-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';
  let headers: Record<string, string> = {};

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Closed' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم المقفول ${Date.now()}` } })).json();
    slug = rest.slug;
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'كبسة', basePrice: 95 } });
    const pub = await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);
    // Open only 03:00-04:00 local daily: closed at almost any run time, and a
    // next opening always exists (today or tomorrow), so the label shows.
    const openingHours: Record<string, string[][]> = {};
    for (let d = 0; d <= 6; d++) openingHours[String(d)] = [['03:00', '04:00']];
    const set = await request.patch(`${API}/restaurants/${restaurantId}/settings`, { headers, data: { openingHours } });
    expect(set.ok()).toBe(true);
  });

  test('banner shows in ar/en/fr with next opening, add disabled, browsing works', async ({ page }) => {
    await page.goto(`/m/${slug}`);
    // Arabic (default)
    await expect(page.getByText('المطعم مقفول دلوقتي')).toBeVisible();
    await expect(page.getByText('يفتح')).toBeVisible();
    // Browsing stays: product is rendered
    await expect(page.getByText('كبسة')).toBeVisible();
    const addBtns = page.locator('button[aria-disabled="true"]');
    await expect(addBtns).toHaveCount(1);
    // aria-disabled makes the element non-actionable, so force the click to
    // prove the onClick guard itself refuses: no cart opens, nothing added.
    await addBtns.first().click({ force: true });
    await expect(addBtns).toHaveCount(1);
    await expect(page.locator('.menu-cart-badge')).toHaveCount(0);

    // English via the header language toggle
    await page.locator('header').getByRole('button', { name: 'English' }).click();
    await expect(page.getByText("We're closed right now")).toBeVisible();
    await expect(page.getByText('Opens')).toBeVisible();

    // French
    await page.locator('header').getByRole('button', { name: 'Français' }).click();
    await expect(page.getByText('Fermé pour le moment')).toBeVisible();
    await expect(page.getByText('Ouvre')).toBeVisible();
  });

  test('reopening clears the banner and re-enables ordering', async ({ page }) => {
    const set = await page.request.patch(`${API}/restaurants/${restaurantId}/settings`, {
      headers, data: { openingHours: null },
    });
    expect(set.ok()).toBe(true);
    await page.goto(`/m/${slug}`);
    await expect(page.getByText('كبسة')).toBeVisible();
    await expect(page.getByText('المطعم مقفول دلوقتي')).toHaveCount(0);
    await expect(page.locator('button[aria-disabled="true"]')).toHaveCount(0);
  });
});
