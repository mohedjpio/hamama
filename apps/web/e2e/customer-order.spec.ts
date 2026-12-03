import { test, expect, Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';

/**
 * The full ordering loop in a real browser: customer configures items,
 * checks out with name/phone/address, the owner sees the order with every
 * detail and advances it, and the customer sees the new status.
 */
test.describe('customer ordering (real browser + real API + real DB)', () => {
  const email = `pw-orders-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';

  test.beforeAll(async ({ request }) => {
    // The pizza image URL must resolve: drop a tiny real png where the API serves /uploads.
    const uploadsDir = path.resolve(__dirname, '../../api/uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, 'e2e-pizza.png'), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Orders' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الطلبات ${Date.now()}` } })).json();
    slug = rest.slug;
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, {
      headers, data: { name: 'برجر', basePrice: 60 },
    });
    const pizza = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, {
      headers, data: { name: 'بيتزا', basePrice: 85 },
    })).json();
    await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/variants`, { headers, data: { name: 'وسط', price: 85 } });
    await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/variants`, { headers, data: { name: 'كبير', price: 120 } });
    const group = await (await request.post(`${API}/restaurants/${restaurantId}/modifier-groups`, {
      headers, data: { name: 'إضافات', minSelections: 0, maxSelections: 2 },
    })).json();
    await request.post(`${API}/restaurants/${restaurantId}/modifier-groups/${group.id}/options`, {
      headers, data: { name: 'جبنة زيادة', priceAdjustment: 20 },
    });
    await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/modifier-groups`, {
      headers, data: { groupId: group.id },
    });
    await request.post(`${API}/restaurants/${restaurantId}/products/${pizza.id}/images`, {
      headers, data: { url: '/uploads/e2e-pizza.png', altText: 'بيتزا' },
    });
    const drinks = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'مشروبات' } })).json();
    await request.post(`${API}/restaurants/${restaurantId}/categories/${drinks.id}/products`, {
      headers, data: { name: 'شاي', basePrice: 15 },
    });
    const pub = await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard/, { timeout: 15000 });
  }

  test('customer configures items, checks out, owner advances, customer sees status', async ({ page }) => {
    await page.goto(`/m/${slug}`);

    // liquid category nav: glow blob sits behind the active chip, first category active
    await expect(page.locator('.menu-cat-nav .ob-liquid')).toBeAttached();
    await expect(page.locator('.menu-cat-chip.ob-liquid-on')).toHaveText('أطباق');
    // tapping a chip moves the blob to it
    await page.locator('.menu-cat-chip', { hasText: 'مشروبات' }).click();
    await expect(page.locator('.menu-cat-chip.ob-liquid-on')).toHaveText('مشروبات');
    await page.locator('.menu-cat-chip', { hasText: 'أطباق' }).click();

    // plain item: one tap adds it and opens the cart
    const plainAdd = page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]');
    await plainAdd.click();
    // fly-to-cart: a glowing dot arcs from the button toward the cart bar
    await expect(page.locator('.ob-fly-dot')).toBeAttached();
    await expect(page.getByRole('dialog').getByText('برجر')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('div[role=dialog]').click({ position: { x: 10, y: 10 } }); // backdrop closes

    // configurable item: variant + modifier + qty 2
    await page.locator('article', { hasText: 'بيتزا' }).first().locator('button[aria-label="customize and add"]').click();
    const modal = page.getByRole('dialog');
    // product-morph entrance: backdrop fade, sheet spring-up, sections stagger in
    await expect(modal).toHaveClass(/ob-backdrop/);
    await expect(modal.locator('.ob-sheet')).toBeAttached();
    await expect(modal.locator('.ob-rise').first()).toBeAttached();
    // hero: dish sits in a glow whose tint follows the selected variant
    await expect(modal.locator('.ob-hero img')).toBeAttached();
    const tintBefore = await modal.locator('.ob-glow').evaluate((el) => (el as HTMLElement).style.background);
    await modal.getByText('كبير').click();
    const tintAfter = await modal.locator('.ob-glow').evaluate((el) => (el as HTMLElement).style.background);
    expect(tintAfter).not.toBe(tintBefore);
    await modal.getByText('جبنة زيادة').click();
    // live unit price on the confirm button: 120 + 20 = 140 exactly,
    // digits in their own chip, currency smaller and apart (no ١٤٠٠ misread)
    const confirmBtn = modal.locator('button', { hasText: 'أضف للطلب' });
    await expect(confirmBtn).toContainText('١٤٠ ج.م.');
    await expect(confirmBtn.locator('.ob-price-chip strong')).toHaveText('١٤٠');
    await expect(confirmBtn.locator('.ob-price-chip small')).toHaveText('ج.م.');
    // price chip sits in the pop wrapper that reacts when the selection changes
    await expect(confirmBtn.locator('.ob-price-pop .ob-price-chip')).toBeAttached();
    await modal.locator('button', { hasText: '+' }).last().click(); // qty stepper up
    await expect(confirmBtn).toContainText('٢٨٠ ج.م.');
    // tap morphs the button (label folds out, check pops in), then adds
    await confirmBtn.click();
    await expect(confirmBtn).toHaveClass(/ob-added/);

    // cart: 3 items, total 60 + 2*(120+20) = 340
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('٣٤٠', { exact: false }).first()).toBeVisible();
    await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();

    // validation: a bad phone is rejected before any request
    await drawer.locator('input').first().fill('أحمد زبون');
    await drawer.locator('input[dir=ltr]').fill('12');
    await drawer.locator('textarea').first().fill('١٥ شارع التحرير، الدقي');
    await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
    await expect(drawer.getByText('اكتب رقم موبايل صحيح')).toBeVisible();

    await drawer.locator('input[dir=ltr]').fill('01012345678');
    await drawer.locator('textarea').nth(1).fill('الدور التالت، جرس مكسور');
    await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();

    // confirmation with order number and live status
    await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 10000 });
    await expect(drawer.getByText('#1')).toBeVisible();
    await expect(drawer.getByText('اتبعت — بانتظار تأكيد المطعم')).toBeVisible();

    // owner side: the order shows with every detail
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    const card = page.locator('article', { hasText: '#1' });
    await expect(card).toBeVisible({ timeout: 10000 });
    await expect(card.getByText('أحمد زبون')).toBeVisible();
    await expect(card.getByText('01012345678')).toBeVisible();
    await expect(card.getByText('١٥ شارع التحرير، الدقي')).toBeVisible();
    await expect(card.getByText('الدور التالت، جرس مكسور')).toBeVisible();
    await expect(card.getByText('2× بيتزا · كبير')).toBeVisible();
    await expect(card.getByText('جبنة زيادة')).toBeVisible();
    await expect(card.getByText('٣٤٠')).toBeVisible();

    // advance: confirm, then prepare
    await card.locator('button', { hasText: 'تأكيد' }).click();
    await expect(page.locator('article', { hasText: '#1' }).getByText('مؤكد').first()).toBeVisible({ timeout: 10000 });

    // customer sees the new status (persistent chip)
    await page.goto(`/m/${slug}`);
    await page.locator('button', { hasText: '#1' }).click();
    await expect(page.getByText('المطعم أكّد طلبك')).toBeVisible({ timeout: 10000 });
  });

  test('a required modifier group blocks the item until chosen', async ({ request, page }) => {
    // add a product with a required group to the same menu
    const loginRes = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${loginRes.accessToken}` };
    const menu = await (await request.get(`${API}/restaurants/${restaurantId}/menus`, { headers })).json();
    const detail = await (await request.get(`${API}/restaurants/${restaurantId}/menus/${menu[0].id}`, { headers })).json();
    const catId = detail.categories[0].id;
    const wings = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${catId}/products`, {
      headers, data: { name: 'وينجز', basePrice: 90 },
    })).json();
    const sauces = await (await request.post(`${API}/restaurants/${restaurantId}/modifier-groups`, {
      headers, data: { name: 'صوص', minSelections: 1, maxSelections: 1 },
    })).json();
    await request.post(`${API}/restaurants/${restaurantId}/modifier-groups/${sauces.id}/options`, {
      headers, data: { name: 'ثوم', priceAdjustment: 0 },
    });
    await request.post(`${API}/restaurants/${restaurantId}/products/${wings.id}/modifier-groups`, {
      headers, data: { groupId: sauces.id },
    });

    await page.goto(`/m/${slug}`);
    await page.locator('article', { hasText: 'وينجز' }).first().locator('button[aria-label="customize and add"]').click();
    const modal = page.getByRole('dialog');
    await modal.locator('button', { hasText: 'أضف للطلب' }).click();
    await expect(modal.getByRole('alert')).toContainText('مطلوب');
    await modal.getByText('ثوم').click();
    await modal.locator('button', { hasText: 'أضف للطلب' }).click();
    await expect(page.getByRole('dialog').getByText('وينجز')).toBeVisible();
  });

  test('last-order chip reorders with current prices and skips items that are gone', async ({ request, page }) => {
    // place a small cash order for the plain burger
    await page.goto(`/m/${slug}`);
    await page.locator('article', { hasText: 'برجر' }).first().locator('button[aria-label="add to cart"]').click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
    await drawer.locator('input').first().fill('منى زبونة');
    await drawer.locator('input[dir=ltr]').fill('01098765432');
    await drawer.locator('textarea').first().fill('٣ شارع سوريا، المهندسين');
    await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
    await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 10000 });

    // back on the menu: the pinned chip now offers "order again"
    await page.goto(`/m/${slug}`);
    await page.locator('button', { hasText: '#2' }).click();
    const againBtn = page.locator('button', { hasText: 'اطلب تاني' });
    await expect(againBtn).toBeVisible();
    await againBtn.click();
    // clean path: cart drawer opens with the burger at its current price
    const cartDialog = page.getByRole('dialog');
    await expect(cartDialog.getByText('برجر')).toBeVisible();
    await expect(cartDialog.getByText('٦٠', { exact: false }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('div[role=dialog]').click({ position: { x: 10, y: 10 } }); // backdrop closes

    // the burger goes unavailable: reorder keeps nothing and says so
    const loginRes = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${loginRes.accessToken}` };
    const menus = await (await request.get(`${API}/restaurants/${restaurantId}/menus`, { headers })).json();
    const detail = await (await request.get(`${API}/restaurants/${restaurantId}/menus/${menus[0].id}`, { headers })).json();
    const burger = detail.categories.flatMap((c: { products: { id: string; name: string }[] }) => c.products)
      .find((p: { name: string }) => p.name === 'برجر');
    const off = await request.patch(`${API}/restaurants/${restaurantId}/products/${burger.id}`, { headers, data: { isAvailable: false } });
    expect(off.ok()).toBe(true);

    await page.goto(`/m/${slug}`);
    await page.locator('button', { hasText: '#2' }).click();
    await page.locator('button', { hasText: 'اطلب تاني' }).click();
    await expect(page.getByText('الأصناف دي مش متاحة دلوقتي')).toBeVisible();
    // and nothing new was added, so the cart drawer stays closed
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('customer cancels a fresh unpaid order from the chip', async ({ page }) => {
    // place a small cash order for the tea
    await page.goto(`/m/${slug}`);
    await page.locator('article', { hasText: 'شاي' }).first().locator('button[aria-label="add to cart"]').click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
    await drawer.locator('input').first().fill('ليلى زبونة');
    await drawer.locator('input[dir=ltr]').fill('01077788899');
    await drawer.locator('textarea').first().fill('٢٢ شارع الحرية، محطة الرمل');
    await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
    await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 10000 });

    // open the pinned chip and cancel with the inline confirm
    await page.goto(`/m/${slug}`);
    await page.locator('button', { hasText: '#3' }).click();
    await page.locator('button', { hasText: 'إلغاء الطلب' }).click();
    await expect(page.getByText('متأكد إنك عايز تلغي الطلب؟')).toBeVisible();
    await page.locator('button', { hasText: 'أيوه، الغي الطلب' }).click();
    await expect(page.getByText('ملغي')).toBeVisible({ timeout: 10000 });
    // cancelled is terminal: the cancel affordance is gone
    await expect(page.locator('button', { hasText: 'إلغاء الطلب' })).toHaveCount(0);
  });
});

