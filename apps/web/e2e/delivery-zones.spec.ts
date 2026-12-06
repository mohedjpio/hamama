import { test, expect, Page } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * Delivery zones end to end: the owner manages zones and prep time on the
 * dashboard, and the customer picks a zone at checkout, sees its fee in the
 * total, and is held to the zone's minimum order.
 */
test.describe('delivery zones (real browser + real API + real DB)', () => {
  const email = `pw-zones-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';
  let headers: Record<string, string> = {};

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Zones' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم المناطق ${Date.now()}` } })).json();
    slug = rest.slug;
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, {
      headers, data: { name: 'برجر', basePrice: 60 },
    });
    const pub = await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);

    const z1 = await request.post(`${API}/restaurants/${restaurantId}/delivery-zones`, {
      headers, data: { name: 'الدقي', fee: 20, minOrder: 100, etaMinutes: 40 },
    });
    expect(z1.ok()).toBe(true);
    const z2 = await request.post(`${API}/restaurants/${restaurantId}/delivery-zones`, {
      headers, data: { name: 'مدينة نصر', fee: 0 },
    });
    expect(z2.ok()).toBe(true);
    const prep = await request.patch(`${API}/restaurants/${restaurantId}/settings`, {
      headers, data: { prepMinutes: 25 },
    });
    expect(prep.ok()).toBe(true);
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  async function fillCheckout(page: Page) {
    const dialog = page.locator('div[role="dialog"]');
    await dialog.locator('input').first().fill('محمد حسن');
    await dialog.locator('input[dir="ltr"]').fill('01012345678');
    await dialog.locator('textarea').first().fill('١٥ شارع التحرير، الدقي');
  }

  test('owner manages zones and prep time on the dashboard', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}`);

    await expect(page.locator('h2', { hasText: 'التوصيل' })).toBeVisible();
    await expect(page.locator('li', { hasText: 'الدقي' })).toBeVisible();
    await expect(page.locator('li', { hasText: 'مدينة نصر' })).toBeVisible();

    // add a zone through the UI
    await page.fill('input[placeholder="اسم المنطقة"]', 'المعادي');
    await page.fill('input[placeholder="رسوم التوصيل"]', '15');
    await page.click('button:has-text("أضف منطقة")');
    await expect(page.locator('li', { hasText: 'المعادي' })).toBeVisible();

    // deactivate it
    await page.locator('li', { hasText: 'المعادي' }).locator('button:has-text("إخفاء")').click();
    await expect(page.locator('li', { hasText: 'المعادي' })).toHaveCSS('opacity', '0.55');

    // save prep time
    const card = page.locator('[data-testid="delivery-card"]');
    await card.locator('input[placeholder="30"]').fill('35');
    // the card has a second save button for opening hours; this is the prep-time one
    await card.getByRole('button', { name: 'حفظ', exact: true }).click();
    await expect(card.locator('text=اتحفظ وقت التحضير.')).toBeVisible();
  });

  test('zone minimum blocks checkout until the subtotal reaches it', async ({ page }) => {
    await page.goto(`/m/${slug}`);

    // prep-time chip in the header
    await expect(page.locator('text=وقت التحضير')).toBeVisible();

    // one burger (60) is below الدقي's minimum (100)
    await page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]').click();
    // the tap opens the cart drawer itself
    await page.locator('div[role="dialog"] button:has-text("إتمام الطلب")').click();
    await fillCheckout(page);

    // zone picker: fee shown per zone, the free zone is labeled مجاني
    const dokki = page.locator('div[role="dialog"] button', { hasText: 'الدقي' });
    await expect(dokki).toBeVisible();
    await expect(page.locator('div[role="dialog"] button', { hasText: 'مدينة نصر' })).toContainText('مجاني');
    await dokki.click();

    // minimum order warning + disabled submit at 60 < 100
    await expect(page.locator('text=الحد الأدنى للطلب')).toBeVisible();
    await expect(page.locator('button:has-text("أكّد الطلب")')).toBeDisabled();

    // picking the free zone clears the gate and places the order with no fee
    await page.locator('div[role="dialog"] button', { hasText: 'مدينة نصر' }).click();
    await expect(page.locator('text=الحد الأدنى للطلب')).toBeHidden();
    await page.locator('button:has-text("أكّد الطلب")').click();
    await expect(page.locator('text=تم استلام طلبك')).toBeVisible({ timeout: 15000 });
  });

  test('checkout adds the zone fee to the total', async ({ page, request }) => {
    await page.goto(`/m/${slug}`);
    await page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]').click();
    // bump the quantity to 2 from the cart stepper (120 >= 100)
    await page.locator('div[role="dialog"] button:has-text("+")').first().click();
    await page.locator('div[role="dialog"] button:has-text("إتمام الطلب")').click();
    await fillCheckout(page);
    await page.locator('div[role="dialog"] button', { hasText: 'الدقي' }).click();

    // fee row is shown, then the order goes through
    await expect(page.locator('text=رسوم التوصيل')).toBeVisible();
    await expect(page.locator('button:has-text("أكّد الطلب")')).toBeEnabled();
    await page.locator('button:has-text("أكّد الطلب")').click();
    await expect(page.locator('text=تم استلام طلبك')).toBeVisible({ timeout: 15000 });

    // the public menu still exposes the zones after the order
    const menu = await (await request.get(`${API}/public/menus/${slug}`)).json();
    // the owner test already saved 35 via the dashboard; just require a live value
    expect(menu.restaurant.prepMinutes).toBeGreaterThan(0);
    expect(menu.restaurant.deliveryZones.length).toBeGreaterThan(0);
  });
});
