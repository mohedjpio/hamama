import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();
const VIDEO_DIR = path.resolve(__dirname, '../test-results/pov-video');

/** A caption pinned to the top of the screen, so the recording explains itself. */
async function cap(page: Page, text: string) {
  await page.evaluate((t) => {
    let el = document.getElementById('pov-cap');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pov-cap';
      el.setAttribute('style', [
        'position:fixed', 'inset-inline:0', 'top:0', 'z-index:99999', 'background:#1c1917', 'color:#fff',
        'font:600 13px/1.45 system-ui,sans-serif', 'padding:8px 12px', 'text-align:center', 'direction:ltr',
      ].join(';'));
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
}

/**
 * The courier's phone, from his side only: what he sees at each step of one
 * order's life, on a 390x844 screen.
 */
test('courier point of view on a phone', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const ownerEmail = `pw-pov-o-${stamp}@test.com`;
  const courierEmail = `pw-pov-c-${stamp}@test.com`;
  for (const e of [ownerEmail, courierEmail]) {
    await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW' } });
  }
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
  const H = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `مطعم المندوب ${stamp}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: H, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أطباق' } })).json();
  const prod = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: H, data: { name: 'كبسة لحم', basePrice: 180 } })).json();
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: H });
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, courierEmail, 'COURIER');

  const place = async () => {
    const r = await request.post(`${API}/public/menus/${rest.slug}/orders`, {
      data: { type: 'DELIVERY', customerName: 'منى سعيد', customerPhone: '01099887766', customerAddress: '١٢ شارع سعد زغلول', items: [{ productId: prod.id, quantity: 1 }] },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  };
  const setStatus = async (id: string, status: string) => {
    const r = await request.patch(`${API}/restaurants/${rest.id}/orders/${id}/status`, { headers: H, data: { status } });
    if (!r.ok()) console.log('STATUS FAIL', status, r.status(), await r.text());
    expect(r.ok()).toBe(true);
  };
  const courierRow = await (await request.get(`${API}/restaurants/${rest.id}/couriers`, { headers: H })).json();
  const courierUserId = courierRow[0].userId;
  const assign = async (id: string) => {
    const r = await request.patch(`${API}/restaurants/${rest.id}/orders/${id}/courier-assignment`, { headers: H, data: { courierUserId } });
    expect(r.ok()).toBe(true);
  };

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    recordVideo: { dir: VIDEO_DIR, size: { width: 390, height: 844 } },
  });
  const page = await context.newPage();

  /* 1. sign in on his phone */
  await page.goto('/login');
  await cap(page, '1. The courier signs in on his phone');
  await page.waitForTimeout(1400);
  await page.fill('input[type=email]', courierEmail);
  await page.fill('input[type=password]', 'password123');
  await page.getByRole('button', { name: 'دخول', exact: true }).last().click();
  await page.waitForURL('**/dashboard', { timeout: 20000 });
  await cap(page, '2. His dashboard lists the restaurant he delivers for');
  await page.waitForTimeout(900);
  await page.click(`a[href="/dashboard/restaurants/${rest.id}/courier"]`);
  await page.waitForURL(`**/restaurants/${rest.id}/courier`, { timeout: 20000 });
  await expect(page.locator('text=توصيلاتي')).toBeVisible({ timeout: 20000 });
  await cap(page, '3. Nothing assigned yet: the empty state');
  await page.waitForTimeout(1400);

  /* 2. an order lands while the kitchen is still working: no phone yet */
  const cash = await place();
  await setStatus(cash.id, 'CONFIRMED');
  await assign(cash.id);
  await page.reload();
  await expect(page.locator('text=مستنية المطبخ')).toBeVisible({ timeout: 20000 });
  await cap(page, '4. Assigned while the kitchen is still working: no phone, no amount');
  await expect(page.locator('text=01099887766')).toHaveCount(0);
  await page.waitForTimeout(3200);

  /* 3. the kitchen finishes: phone, amount and items appear */
  await setStatus(cash.id, 'PREPARING');
  await setStatus(cash.id, 'READY');
  await page.reload();
  await expect(page.locator('text=01099887766')).toBeVisible({ timeout: 20000 });
  await cap(page, '5. Ready: customer phone, address, items, and 180 EGP to collect');
  await page.waitForTimeout(2600);

  /* 4. he starts the delivery and writes to the customer */
  await page.locator('button:has-text("ابدأ التوصيل")').first().click();
  await expect(page.locator('text=في الطريق').first()).toBeVisible({ timeout: 15000 });
  await cap(page, '6. He starts the delivery');
  await page.waitForTimeout(1800);
  await page.locator('button:has-text("محادثة")').first().click();
  await page.locator('input[placeholder="اكتب رسالة"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.locator('input[placeholder="اكتب رسالة"]').fill('أنا في الطريق، خمس دقايق وأكون عندك');
  await page.locator('button:has-text("إرسال")').click();
  await expect(page.locator('text=خمس دقايق')).toBeVisible({ timeout: 15000 });
  await cap(page, '7. He writes to the customer');
  await page.waitForTimeout(900);

  // the customer writes back from his tracking screen
  const lookup = await (await request.get(`${API}/public/menus/${rest.slug}/orders/${cash.orderNumber}?phone=01099887766`)).json();
  if (lookup.chatToken) {
    await request.post(`${API}/public/order-chat/${lookup.chatToken}`, { data: { text: 'تمام، الدور الثالث والجرس مش شغال' } });
  }
  await page.waitForTimeout(6500);
  await cap(page, '8. The customer answers, and he sees it here');
  await expect(page.locator('text=الدور الثالث')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1600);

  /* 5. cash order: he picks the method, and that closes the order */
  await cap(page, '9. Cash order: the four ways the money can reach him');
  await expect(page.locator('button:has-text("كاش")')).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(3000);
  await cap(page, '10. He taps cash: this is what closes the order');
  await page.locator('button:has-text("كاش")').click();
  await page.waitForTimeout(1200);
  await cap(page, '11. Closed: it leaves his active list');
  await expect(page.locator('text=مفيش توصيل تشتغل عليه دلوقتي')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(2000);
  await cap(page, '12. The History tab: finished, and the customer phone is gone');
  await page.getByRole('tab', { name: /السجل/ }).click();
  await expect(page.locator('text=01099887766')).toHaveCount(0);
  await page.waitForTimeout(2600);

  /* 6. an order paid online: no money to collect, no method to pick */
  const online = await place();
  script('set-paid.mjs', online.id);
  await setStatus(online.id, 'CONFIRMED');
  await setStatus(online.id, 'PREPARING');
  await setStatus(online.id, 'READY');
  await assign(online.id);
  await page.reload();
  await page.getByRole('tab', { name: /طلباتي/ }).click();
  await cap(page, '13. An order paid online: "paid", nothing to collect');
  await expect(page.locator('text=مدفوع أونلاين').first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(3000);
  await page.locator('button:has-text("ابدأ التوصيل")').first().click();
  await expect(page.locator('text=في الطريق').first()).toBeVisible({ timeout: 15000 });
  await cap(page, '14. No method buttons on a paid order: just "delivered"');
  await page.waitForTimeout(2200);
  await page.locator('button:has-text("تم التسليم")').first().click();
  await page.waitForTimeout(2500);

  /* 7. his own contact card, on its own tab */
  await cap(page, '15. His profile tab: his number and the switch that shows it');
  await page.getByRole('tab', { name: /بياناتي/ }).click();
  await page.waitForTimeout(1400);
  await page.locator('input[aria-label="رقمي"]').fill('01005556677');
  await page.locator('input[type="checkbox"]').check();
  await page.locator('button:has-text("حفظ")').click();
  await expect(page.locator('text=اتحفظ')).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(2200);

  await page.screenshot({ path: path.resolve(__dirname, '../test-results/pov-final.png'), fullPage: true });
  const video = page.video();
  await context.close();
  if (video) console.log(`VIDEO pov ${await video.path()}`);
});
