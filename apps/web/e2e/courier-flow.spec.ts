import { test, expect, BrowserContext, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();
const VIDEO_DIR = path.resolve(__dirname, '../test-results/courier-video');

/** Every screen in the flow gets its own recorded context, so the run can be cut into one video. */
async function ctx(browser: import('@playwright/test').Browser, file: string): Promise<{ c: BrowserContext; p: Page }> {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 800 } } });
  const p = await c.newPage();
  (p as unknown as { __name?: string }).__name = file;
  return { c, p };
}

async function signIn(page: Page, token: string, refreshToken: string, url: string) {
  await page.addInitScript(([a, r]) => {
    localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax';
    localStorage.setItem('refreshToken', r);
    localStorage.setItem('locale', 'ar');
  }, [token, refreshToken]);
  await page.goto(url);
}

test('the whole courier flow: assign, deliver, collect, chat, report', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const ownerEmail = `pw-cf-o-${stamp}@test.com`;
  const courierEmail = `pw-cf-c-${stamp}@test.com`;
  for (const e of [ownerEmail, courierEmail]) {
    await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW' } });
  }
  const owner = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
  const H = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers: H, data: { name: `مطعم المندوب ${stamp}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: H, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: H, data: { name: 'أطباق' } })).json();
  await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: H, data: { name: 'كبسة لحم', basePrice: 180 } });
  expect((await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: H })).ok()).toBe(true);
  script('upgrade-plan.mjs', rest.id, 'pro');
  script('add-member.mjs', rest.id, courierEmail, 'COURIER');
  const courier = await (await request.post(`${API}/auth/login`, { data: { email: courierEmail, password: 'password123' } })).json();

  const videos: { name: string; ctx: BrowserContext }[] = [];
  const take = async (name: string) => { const { c, p } = await ctx(browser, name); videos.push({ name, ctx: c }); return p; };
  const save = async (name: string) => {
    const v = videos.find((x) => x.name === name);
    if (!v) return;
    const page = v.ctx.pages()[0];
    const video = page.video();
    await v.ctx.close();
    if (video) console.log(`VIDEO ${name} ${await video.path()}`);
  };

  /* 1. the customer orders, and stays on the tracking screen */
  const customer = await take('customer');
  await customer.goto(`/m/${rest.slug}`);
  await customer.locator('article', { hasText: 'كبسة لحم' }).first().locator('button[aria-label="add to cart"]').click();
  await customer.locator('div[role="dialog"] button:has-text("إتمام الطلب")').click();
  const dialog = customer.locator('div[role="dialog"]');
  await dialog.locator('input').first().fill('منى سعيد');
  await dialog.locator('input[dir="ltr"]').fill('01099887766');
  await dialog.locator('textarea').first().fill('١٢ شارع سعد زغلول، الإسكندرية');
  await dialog.locator('button:has-text("أكّد الطلب")').click();
  await expect(customer.locator('text=تم استلام طلبك')).toBeVisible({ timeout: 20000 });

  const orders = await (await request.get(`${API}/restaurants/${rest.id}/orders`, { headers: H })).json();
  const order = orders[0];
  const setStatus = async (status: string) => {
    const r = await request.patch(`${API}/restaurants/${rest.id}/orders/${order.id}/status`, { headers: H, data: { status } });
    expect(r.ok()).toBe(true);
  };
  for (const s of ['CONFIRMED', 'PREPARING', 'READY']) await setStatus(s);

  /* 2. the owner puts the order on the courier from the board */
  const board = await take('board');
  await signIn(board, owner.accessToken, owner.refreshToken, `/dashboard/restaurants/${rest.id}/orders`);
  await expect(board.locator(`text=#${order.orderNumber}`).first()).toBeVisible({ timeout: 20000 });
  await board.locator(`select[aria-label="حساب المندوب"]`).first().selectOption({ label: 'PW' });
  await expect(board.locator('text=اتحدد المندوب.')).toBeVisible({ timeout: 10000 });
  await board.waitForTimeout(800);
  await board.waitForTimeout(600);
  await board.waitForTimeout(1200);
  await save('board');

  /* 3. the courier sees the order, starts the delivery, writes to the customer */
  const cp = await take('courier');
  await signIn(cp, courier.accessToken, courier.refreshToken, `/dashboard/restaurants/${rest.id}/courier`);
  await expect(cp.locator('text=توصيلاتي')).toBeVisible({ timeout: 20000 });
  const card = cp.locator('article', { hasText: `#${order.orderNumber}` });
  await expect(card).toBeVisible({ timeout: 15000 });
  await expect(card.locator('text=01099887766')).toBeVisible();
  await expect(card.locator('text=المطلوب تحصيله')).toBeVisible();
  // his number lives on the profile tab, so open it first
  await cp.getByRole('tab', { name: 'بياناتي' }).click();
  await cp.locator('input[aria-label="رقمي"]').fill('01005556677');
  await cp.locator('input[type="checkbox"]').check();
  await cp.locator('button:has-text("حفظ")').click();
  await expect(cp.locator('text=اتحفظ')).toBeVisible({ timeout: 10000 });
  await cp.getByRole('tab', { name: 'طلباتي' }).click();
  await cp.waitForTimeout(800);
  await cp.waitForTimeout(800);
  await card.locator('button:has-text("ابدأ التوصيل")').click();
  await expect(card.locator('text=في الطريق')).toBeVisible({ timeout: 15000 });
  await card.locator('button:has-text("محادثة")').click();
  await card.locator('.order-chat').scrollIntoViewIfNeeded();
  await cp.waitForTimeout(1000);
  await card.locator('input[placeholder="اكتب رسالة"]').fill('أنا في الطريق، خمس دقايق وأكون عندك');
  await card.locator('button:has-text("إرسال")').click();
  await expect(card.locator('text=خمس دقايق')).toBeVisible({ timeout: 15000 });
  await cp.waitForTimeout(1500);

  /* 4. the customer answers from the tracking screen */
  const chatBox = customer.locator('.order-chat').first();
  await expect(chatBox.locator('text=خمس دقايق')).toBeVisible({ timeout: 20000 });
  // the number he chose to share is on the customer's thread
  await expect(chatBox.locator('text=01005556677')).toBeVisible({ timeout: 15000 });
  await chatBox.scrollIntoViewIfNeeded();
  await customer.waitForTimeout(2000);
  await chatBox.locator('input[placeholder="اكتب رسالة"]').fill('تمام، الدور الثالث والجرس مش شغال');
  await chatBox.locator('button:has-text("إرسال")').click();
  await expect(chatBox.locator('text=الدور الثالث')).toBeVisible({ timeout: 10000 });
  await customer.waitForTimeout(2500);
  await save('customer');

  /* 5. the courier reads it and hands the order over as cash */
  await expect(card.locator('text=الدور الثالث')).toBeVisible({ timeout: 20000 });
  await cp.waitForTimeout(1200);
  await card.locator('button:has-text("كاش")').click();
  await expect(cp.locator('text=مفيش توصيل تشتغل عليه دلوقتي')).toBeVisible({ timeout: 15000 });
  await cp.waitForTimeout(1500);
  await save('courier');

  /* 6. the owner opens the couriers page for the day */
  const report = await take('report');
  await signIn(report, owner.accessToken, owner.refreshToken, `/dashboard/restaurants/${rest.id}/couriers`);
  await expect(report.locator('h1:has-text("المندوبين")')).toBeVisible({ timeout: 20000 });
  await expect(report.locator('text=المحصّل حسب طريقة الدفع').first()).toBeVisible({ timeout: 15000 });
  await expect(report.locator('text=كاش').first()).toBeVisible();
  await report.waitForTimeout(1000);
  await report.locator('button:has-text("الطلبات")').first().click();
  await expect(report.locator(`text=#${order.orderNumber}`)).toBeVisible({ timeout: 10000 });
  await report.waitForTimeout(1200);
  await report.screenshot({ path: path.resolve(__dirname, '../test-results/couriers-page.png'), fullPage: true });
  await save('report');
});
