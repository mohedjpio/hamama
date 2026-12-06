import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();
const VIDEO_DIR = path.resolve(__dirname, '../test-results/customer-video');

/** A caption pinned to the top of the screen, so the recording explains itself. */
async function cap(page: Page, text: string) {
  await page.evaluate((t) => {
    let el = document.getElementById('cust-cap');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cust-cap';
      el.setAttribute('style', [
        'position:fixed', 'inset-inline:0', 'top:0', 'z-index:99999', 'pointer-events:none', 'background:#1c1917', 'color:#fff',
        'font:600 12.5px/1.35 system-ui,sans-serif', 'padding:6px 10px', 'text-align:center', 'direction:ltr',
      ].join(';'));
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
}

const hold = (page: Page, ms = 2000) => page.waitForTimeout(ms);

const AR = '٠١٢٣٤٥٦٧٨٩';
/** Prices render in Arabic-Indic digits; compare on plain digits. */
async function hasNum(loc: import('@playwright/test').Locator, want: string) {
  await expect.poll(async () => (await loc.innerText()).replace(/[٠-٩]/g, (d) => String(AR.indexOf(d))).replace(/[,٬]/g, ''), { timeout: 10000 }).toContain(want);
}

/**
 * The customer's phone, from his side only: a QR on the table to the order at
 * his door, on a 390x844 screen. No dashboard, no staff screens.
 */
test('customer point of view on a phone', async ({ browser, request }) => {
  test.setTimeout(420_000);
  const stamp = Date.now();
  const ownerEmail = `pw-cpov-o-${stamp}@test.com`;
  const courierEmail = `pw-cpov-c-${stamp}@test.com`;
  for (const e of [ownerEmail, courierEmail]) {
    // the courier's own name is what the customer's chat header shows
    await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: e === courierEmail ? 'كابتن سيد' : 'PW' } });
  }
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
  const H = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `مطعم النخيل ${String(stamp).slice(-4)}` } })).json();
  // the slug has to be unique per run; the name the customer reads should not look like a test
  await request.patch(`${API}/restaurants/${rest.id}`, { headers: H, data: { name: 'مطعم النخيل' } });
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: H, data: { name: 'منيو النخيل' } })).json();
  const mains = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أطباق رئيسية' } })).json();
  const drinks = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'مشروبات' } })).json();
  await request.post(`${API}/restaurants/${rest.id}/categories/${mains.id}/products`, { headers: H, data: { name: 'كبسة لحم', basePrice: 180 } });
  const pizza = await (await request.post(`${API}/restaurants/${rest.id}/categories/${mains.id}/products`, { headers: H, data: { name: 'بيتزا مارغريتا', basePrice: 85 } })).json();
  await request.post(`${API}/restaurants/${rest.id}/categories/${drinks.id}/products`, { headers: H, data: { name: 'شاي بالنعناع', basePrice: 15 } });
  await request.post(`${API}/restaurants/${rest.id}/products/${pizza.id}/variants`, { headers: H, data: { name: 'وسط', price: 85 } });
  await request.post(`${API}/restaurants/${rest.id}/products/${pizza.id}/variants`, { headers: H, data: { name: 'كبير', price: 120 } });
  const extras = await (await request.post(`${API}/restaurants/${rest.id}/modifier-groups`, { headers: H, data: { name: 'إضافات', minSelections: 0, maxSelections: 2 } })).json();
  await request.post(`${API}/restaurants/${rest.id}/modifier-groups/${extras.id}/options`, { headers: H, data: { name: 'جبنة زيادة', priceAdjustment: 20 } });
  await request.post(`${API}/restaurants/${rest.id}/products/${pizza.id}/modifier-groups`, { headers: H, data: { groupId: extras.id } });
  expect((await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: H })).ok()).toBe(true);
  await request.post(`${API}/restaurants/${rest.id}/delivery-zones`, { headers: H, data: { name: 'سموحة', fee: 15, minOrder: 50, etaMinutes: 35 } });
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, courierEmail, 'COURIER');
  const courierAuth = await (await request.post(`${API}/auth/login`, { data: { email: courierEmail, password: 'password123' } })).json();
  const courierRow = await (await request.get(`${API}/restaurants/${rest.id}/couriers`, { headers: H })).json();

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    recordVideo: { dir: VIDEO_DIR, size: { width: 390, height: 844 } },
  });
  const page = await context.newPage();
  const drawer = page.locator('div[role="dialog"]');
  const refreshStatus = page.locator('button:has-text("تحديث الحالة")');
  const closeDrawer = async () => {
    await page.keyboard.press('Escape');
    if (await drawer.count()) await drawer.click({ position: { x: 10, y: 10 } });
  };

  /* 1. the QR on the table opens the menu */
  await page.goto(`/m/${rest.slug}?ref=qr`);
  await expect(page.locator('article', { hasText: 'كبسة لحم' }).first()).toBeVisible({ timeout: 25000 });
  await cap(page, '1. The QR on the table opens the menu');
  await hold(page, 2400);

  /* 2. the language switch, three languages, one tap each */
  // A tap that lands before the page finishes hydrating is a no-op, so a switch
  // that did not take is retried once instead of failing the recording.
  const switchLang = async (label: string, placeholder: RegExp) => {
    const search = page.locator('input[type=search]').first();
    await page.locator('header').getByRole('button', { name: label }).click();
    try {
      await expect(search).toHaveAttribute('placeholder', placeholder, { timeout: 4000 });
    } catch {
      await page.locator('header').getByRole('button', { name: label }).click();
      await expect(search).toHaveAttribute('placeholder', placeholder, { timeout: 20000 });
    }
  };
  await switchLang('English', /Search/);
  await cap(page, '2. English: the same menu, translated');
  await hold(page, 2200);
  await switchLang('Français', /Rechercher/);
  await cap(page, '3. French too, the whole menu');
  await hold(page, 2200);
  await switchLang('عربي', /أكلة/);
  await cap(page, '4. Back to Arabic, right to left');
  await hold(page, 1600);

  /* 3. browsing and search */
  await page.locator('.menu-cat-chip', { hasText: 'مشروبات' }).click();
  await cap(page, '5. Categories jump to a section');
  await hold(page, 2000);
  await page.locator('.menu-cat-chip', { hasText: 'أطباق رئيسية' }).click();
  await page.locator('input[type=search]').first().fill('بيتزا');
  await expect(page.locator('article', { hasText: 'كبسة لحم' })).toHaveCount(0);
  await cap(page, '6. Search finds a dish by name');
  await hold(page, 2400);
  await page.locator('input[type=search]').first().fill('');
  await expect(page.locator('article', { hasText: 'كبسة لحم' }).first()).toBeVisible();

  /* 4. one dish, its size and its extras */
  await page.locator('article', { hasText: 'بيتزا مارغريتا' }).first().locator('button[aria-label="customize and add"]').click();
  const modal = page.getByRole('dialog');
  await expect(modal).toHaveClass(/ob-backdrop/);
  await cap(page, '7. A dish with its sizes and extras');
  await hold(page, 2000);
  await modal.getByText('كبير').click();
  await modal.getByText('جبنة زيادة').click();
  await expect(modal.locator('button', { hasText: 'أضف للطلب' })).toContainText('١٤٠');
  await cap(page, '8. The price follows the choices');
  await hold(page, 2200);
  await modal.locator('button', { hasText: 'أضف للطلب' }).click();
  await expect(page.getByRole('dialog').getByText('بيتزا مارغريتا')).toBeVisible();
  await cap(page, '9. In the cart, with a running total');
  await hold(page, 1800);

  /* 5. checkout: delivery or pickup, the zone, cash */
  await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
  await cap(page, '10. Delivery or pickup, your choice');
  await hold(page, 1800);
  await drawer.locator('button', { hasText: 'استلام' }).first().click();
  await hold(page, 1500);
  await drawer.locator('button', { hasText: 'توصيل' }).first().click();
  await expect(drawer.locator('textarea')).toHaveCount(2);
  await drawer.locator('input').first().fill('منى سعيد');
  await drawer.locator('input[dir=ltr]').fill('01099887766');
  await drawer.locator('textarea').first().fill('١٢ شارع سعد زغلول، سموحة');
  await drawer.locator('button', { hasText: 'سموحة' }).click();
  await hasNum(drawer.getByText('الإجمالي').last().locator('..'), '155');
  await cap(page, '11. The zone brings its fee and time');
  await hold(page, 2400);
  await drawer.locator('textarea').nth(1).fill('الدور الثالث، الجرس مش شغال');
  const payRadios = drawer.getByRole('radio');
  if (await payRadios.count()) {
    await cap(page, '12. Cash at the door, or pay online');
    await hold(page, 2600);
    await payRadios.first().click();
  } else {
    await cap(page, '12. Cash at the door');
    await hold(page, 2000);
  }
  await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
  await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 20000 });
  await cap(page, '13. Ordered, with a number to follow');
  await hold(page, 2600);
  const placedText = await drawer.innerText();
  const orderNumber = Number(placedText.match(/#(\d+)/)?.[1]);
  expect(orderNumber).toBeGreaterThan(0);
  const orders = await (await request.get(`${API}/restaurants/${rest.id}/orders`, { headers: H })).json();
  const order = orders.find((o: { orderNumber: number }) => o.orderNumber === orderNumber);
  const setStatus = async (status: string) => {
    const r = await request.patch(`${API}/restaurants/${rest.id}/orders/${order.id}/status`, { headers: H, data: { status } });
    if (!r.ok()) console.log('STATUS FAIL', status, r.status(), await r.text());
    expect(r.ok()).toBe(true);
  };

  /* 6. the same order, followed from the chip on the menu */
  await closeDrawer();
  await page.locator(`button:has-text("#${orderNumber}")`).first().click();
  await expect(page.getByText('بانتظار تأكيد المطعم')).toBeVisible({ timeout: 20000 });
  await cap(page, '14. Pinned to the menu, live');
  await hold(page, 2200);

  await setStatus('CONFIRMED');
  await refreshStatus.click();
  await expect(page.getByText('المطعم أكّد طلبك')).toBeVisible({ timeout: 20000 });
  await cap(page, '15. Confirmed by the restaurant');
  await hold(page, 2000);

  await setStatus('PREPARING');
  await refreshStatus.click();
  await expect(page.getByText('طلبك بيتحضّر')).toBeVisible({ timeout: 20000 });
  await cap(page, '16. In the kitchen');
  await hold(page, 2000);

  await setStatus('READY');
  await refreshStatus.click();
  await expect(page.getByText('طلبك جاهز')).toBeVisible({ timeout: 20000 });
  await cap(page, '17. Ready and waiting for the courier');
  await hold(page, 2000);

  /* 7. out for delivery: the courier's name and number */
  // The number on the tracking page is the courier's own, and only while he shares
  // it: he sets it on his profile first, then the order takes it when it is assigned.
  await request.patch(`${API}/restaurants/${rest.id}/courier/profile`, {
    headers: { authorization: `Bearer ${courierAuth.accessToken}` }, data: { phone: '01005556677', sharePhone: true },
  });
  await request.patch(`${API}/restaurants/${rest.id}/orders/${order.id}/courier-assignment`, { headers: H, data: { courierUserId: courierRow[0].userId } });
  await setStatus('OUT_FOR_DELIVERY');
  await refreshStatus.click();
  await expect(page.getByText('طلبك في الطريق إليك')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('a:has-text("اتصل بالمندوب")')).toHaveAttribute('href', 'tel:01005556677');
  await cap(page, '18. On the way: one tap to call him');
  await hold(page, 2600);

  /* 8. the chat, both sides */
  const chat = page.locator('.order-chat').first();
  await expect(chat.locator('input[placeholder="اكتب رسالة"]')).toBeVisible({ timeout: 20000 });
  await chat.locator('input[placeholder="اكتب رسالة"]').fill('أنا في الدور الثالث، الجرس مش شغال');
  await chat.locator('button:has-text("إرسال")').click();
  await expect(chat.getByText('الجرس مش شغال')).toBeVisible({ timeout: 15000 });
  await cap(page, '19. He writes to the courier in the order');
  await hold(page, 2200);
  const replied = await request.post(`${API}/restaurants/${rest.id}/courier/orders/${order.id}/chat`, {
    headers: { authorization: `Bearer ${courierAuth.accessToken}` }, data: { text: 'وصلت، مستنيك تحت بخمس دقايق' },
  });
  expect(replied.ok()).toBe(true);
  await expect(chat.getByText('مستنيك تحت')).toBeVisible({ timeout: 20000 });
  await cap(page, '20. And the courier answers from his side');
  await hold(page, 2600);

  /* 9. delivered */
  await setStatus('COMPLETED');
  await refreshStatus.click();
  await expect(page.getByText('تم التسليم').first()).toBeVisible({ timeout: 20000 });
  await cap(page, '21. Delivered: the chat closes too');
  await hold(page, 2400);

  /* 10. order it again in one tap */
  await page.locator(`button:has-text("#${orderNumber}")`).first().click();
  await page.locator(`button:has-text("#${orderNumber}")`).first().click();
  await page.locator('button:has-text("اطلب تاني")').click();
  await expect(drawer.getByText('بيتزا مارغريتا')).toBeVisible({ timeout: 20000 });
  await cap(page, "22. Order again, today's prices");
  await hold(page, 2600);
  await closeDrawer();

  /* 11. cancel while the order is still new */
  await page.locator('article', { hasText: 'شاي بالنعناع' }).first().locator('button[aria-label="add to cart"]').click();
  await drawer.locator('button', { hasText: 'إتمام الطلب' }).click();
  await drawer.locator('button', { hasText: 'استلام' }).first().click();
  await drawer.locator('input').first().fill('منى سعيد');
  await drawer.locator('input[dir=ltr]').fill('01099887766');
  await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
  await expect(drawer.getByText('تم استلام طلبك')).toBeVisible({ timeout: 20000 });
  const secondNumber = Number((await drawer.innerText()).match(/#(\d+)/)?.[1]);
  await closeDrawer();
  await page.locator(`button:has-text("#${secondNumber}")`).first().click();
  await page.locator('button:has-text("إلغاء الطلب")').click();
  await expect(page.getByText('متأكد إنك عايز تلغي الطلب؟')).toBeVisible();
  await cap(page, '23. Cancel while the order is still new');
  await hold(page, 2400);
  await page.locator('button:has-text("أيوه، الغي الطلب")').click();
  await expect(page.getByText('ملغي').first()).toBeVisible({ timeout: 15000 });
  await cap(page, '24. Cancelled, and final');
  await hold(page, 2200);

  /* 12. closed restaurant: browsing stays, ordering stops */
  const closedHours: Record<string, string[][]> = {};
  for (let d = 0; d <= 6; d++) closedHours[String(d)] = [['03:00', '04:00']];
  expect((await request.patch(`${API}/restaurants/${rest.id}/settings`, { headers: H, data: { openingHours: closedHours } })).ok()).toBe(true);
  await page.goto(`/m/${rest.slug}`);
  await expect(page.getByText('المطعم مقفول دلوقتي')).toBeVisible({ timeout: 25000 });
  await cap(page, '25. Closed: next opening time shown');
  await hold(page, 3000);
  expect((await request.patch(`${API}/restaurants/${rest.id}/settings`, { headers: H, data: { openingHours: null } })).ok()).toBe(true);

  await page.screenshot({ path: path.resolve(__dirname, '../test-results/customer-pov-final.png'), fullPage: true });
  const video = page.video();
  await context.close();
  if (video) console.log(`VIDEO customer-pov ${await video.path()}`);
});
