import { test, expect, chromium, type APIRequestContext } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * The guest's own path through the public menu: open it, put a dish in the
 * order, reach the order form. Stage 3 cuts MenuRenderer and the ordering
 * sheets, and this is the test that says a guest still gets through.
 *
 * The add button on every item carries one of two labels: a dish that has sizes
 * or extras opens its options first ("customize and add"), a plain dish goes
 * straight in ("add to cart"). Both are the same action, so this spec covers
 * both and is the one place that names them.
 *
 * With SHOTS=<dir> it also photographs the menu, the cart and the order form.
 */
const API = 'http://localhost:3001/api/v1';
const OUT = process.env.SHOTS ?? '';
const ADD = 'button[aria-label="add to cart"], button[aria-label="customize and add"]';

async function seed(request: APIRequestContext) {
  const email = `pw-guest-${Date.now()}@test.com`;
  // A fixed name keeps the screenshots comparable between runs: the only
  // thing that should move them is the code. The slug has to be unique, and
  // it is not on screen, so it carries the timestamp.
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Guest' } });
  const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  const headers = { authorization: `Bearer ${login.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: 'مطعم الزائر', slug: `guest-${Date.now()}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  for (let i = 0; i < 4; i++) {
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, {
      headers, data: { name: `طبق ${i + 1}`, basePrice: 60 + i * 15 },
    });
  }
  // A second category, so the category navigation is part of the picture too.
  const cat2 = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'مشروبات' } })).json();
  for (let i = 0; i < 2; i++) {
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat2.id}/products`, {
      headers, data: { name: `مشروب ${i + 1}`, basePrice: 25 + i * 10 },
    });
  }
  const pub = await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  expect(pub.ok()).toBe(true);
  return { rest };
}

test('guest opens the menu, adds a dish and reaches the order form', async ({ request }) => {
  test.setTimeout(120_000);
  const { rest } = await seed(request);
  if (OUT) mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch();
  // The menu animates continuously (the glow drifts), so a screenshot is only
  // comparable between runs with motion turned down.
  const ctx = await browser.newContext({
    viewport: { width: 430, height: 932 }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // 1. the menu loads and its dishes are on it
  await page.goto(`http://localhost:3100/m/${rest.slug}`);
  await expect(page.locator('article', { hasText: 'طبق 1' }).first()).toBeVisible({ timeout: 30_000 });
  if (OUT) await page.screenshot({ path: `${OUT}/guest-menu.png`, fullPage: true });

  // 2. the add button is there, and a plain dish goes straight into the order
  const add = page.locator('article', { hasText: 'طبق 1' }).first().locator(ADD).first();
  await expect(add).toBeVisible();
  await add.click();
  await expect(page.locator('.menu-cart-badge')).toHaveText('1', { timeout: 10_000 });

  // 3. the cart drawer opens by itself on add and holds that dish
  const drawer = page.locator('[role="dialog"]');
  await expect(drawer).toContainText('طبق 1', { timeout: 10_000 });
  // let the "fly to cart" dot finish, or it lands mid-flight in the picture
  await page.waitForTimeout(700);
  if (OUT) await page.screenshot({ path: `${OUT}/guest-cart.png` });

  // 4. the order form is one step further, with the fields a guest must fill
  await drawer.locator('button', { hasText: 'إتمام الطلب' }).first().click();
  await expect(drawer.locator('input').first()).toBeVisible({ timeout: 10_000 });
  await expect(drawer).toContainText('رقم الموبايل');
  if (OUT) await page.screenshot({ path: `${OUT}/guest-order-form.png` });

  // Each template that has its own block of layouts gets a picture, so moving
  // one of those blocks has something to be compared against.
  for (const tpl of ['flavio', 'orbit', 'slider', 'blendy']) {
    await page.goto(`http://localhost:3100/m/${rest.slug}?template=${tpl}`);
    // the slider has no <article> cards, so readiness is the menu itself
    await expect(page.locator('main').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    if (OUT) await page.screenshot({ path: `${OUT}/guest-${tpl}.png`, fullPage: true });
  }

  expect(errors, `page errors: ${errors.join(' | ')}`).toHaveLength(0);
  await ctx.close();
  await browser.close();
});
