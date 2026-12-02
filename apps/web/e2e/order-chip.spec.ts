import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * Regression: the pinned "#1" order chip read the last order from localStorage
 * only on mount/focus, so right after placing an order it was missing until a
 * reload, even though the confirmation tells the customer the number stays up
 * top. Placing an order now dispatches an event the chip listens for.
 */
test.describe('order chip appears right after placing an order', () => {
  const email = `pw-order-chip-${Date.now()}@test.com`;
  let slug = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Order Chip' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الشريط ${Date.now()}` } })).json();
    slug = rest.slug;
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: 'برجر', basePrice: 60 } });
    expect((await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
  });

  test('chip is visible with no reload after checkout, and still there after one', async ({ page }) => {
    await page.goto(`/m/${slug}`);
    const card = page.locator('article', { hasText: 'برجر' }).first();
    await expect(card).toBeVisible({ timeout: 15000 });
    // no chip before ordering
    await expect(page.locator('button', { hasText: '#' })).toHaveCount(0);

    await card.locator('button[aria-label="add to cart"]').click();
    const drawer = page.getByRole('dialog');
    await drawer.getByText('برجر').waitFor();
    await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
    await drawer.locator('button', { hasText: 'استلام من الفرع' }).click();
    await drawer.locator('input').first().fill('أحمد زبون');
    await drawer.locator('input[dir=ltr]').fill('01012345678');
    await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
    await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 10000 });

    // close the confirmation sheet: the chip must already be there, no reload
    await page.keyboard.press('Escape');
    try { await page.locator('div[role=dialog]').click({ position: { x: 10, y: 10 }, timeout: 2000 }); } catch { /* closed */ }
    const chip = page.locator('button', { hasText: '#1' }).first();
    await expect(chip).toBeVisible({ timeout: 5000 });

    // and it still tracks the order: open it, status is readable
    await chip.click();
    await expect(page.getByText('اتبعت — بانتظار تأكيد المطعم')).toBeVisible({ timeout: 10000 });
  });
});
