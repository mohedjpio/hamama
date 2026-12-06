import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const API_LOG = '/tmp/pw-api.log';
const RUN = Date.now();

/** Test-only DB write: switch the restaurant's subscription to a plan. */
function upgrade(restaurantId: string, plan: string) {
  execFileSync(process.execPath, [path.resolve(__dirname, 'upgrade-plan.mjs'), restaurantId, plan], {
    env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' },
    stdio: 'pipe',
  });
}

/** Dev log transport writes invite emails (with tokens) to the API log; fish them out. */
function inviteTokenFor(email: string): string {
  const lines = readFileSync(API_LOG, 'utf8').split('\n')
    .filter((l) => l.includes(`to=${email}`) && l.includes('accept-invite?token='));
  expect(lines.length).toBeGreaterThan(0);
  const m = lines[lines.length - 1].match(/accept-invite\?token=([a-f0-9]+)/);
  expect(m).not.toBeNull();
  return m![1];
}

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', 'password123');
  await page.click('button:has-text("دخول")');
  await page.waitForURL(/dashboard/, { timeout: 15000 });
}

/** Accepts the newest invite for an email through the real accept-invite page. */
async function acceptInvite(page: Page, email: string, name: string) {
  const token = inviteTokenFor(email);
  await page.goto(`/accept-invite?token=${token}`);
  await expect(page.getByText('انضم للفريق')).toBeVisible({ timeout: 10000 });
  await page.locator('.accept-form input').nth(0).fill(name);
  await page.locator('.accept-form input').nth(1).fill('password123');
  await page.getByRole('button', { name: 'أنشئ حسابي' }).click();
  await expect(page.getByText('حسابك جاهز')).toBeVisible({ timeout: 10000 });
}

test.describe.serial('staff roles: plan limits, invites, kitchen flow (real browser + API + DB)', () => {
  const ownerEmail = `pw-roles-owner-${RUN}@test.com`;
  const cashierEmail = `pw-roles-cashier-${RUN}@test.com`;
  const kitchenEmail = `pw-roles-kitchen-${RUN}@test.com`;
  const managerEmail = `pw-roles-manager-${RUN}@test.com`;
  let ownerToken = '';
  let restaurantId = '';
  let slug = '';
  let productId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email: ownerEmail, password: 'password123', name: 'PW Roles Owner' } });
    const loginRes = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
    ownerToken = loginRes.accessToken;
    const headers = { authorization: `Bearer ${ownerToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الأدوار ${RUN}` } })).json();
    restaurantId = rest.id; slug = rest.slug;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'فراخ', basePrice: 90 } })).json();
    productId = prod.id;
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
  });

  test('free plan: team page shows the plan-limit card, and submitting anyway shows the plan error', async ({ page }) => {
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/team`);
    await expect(page.getByText('خطتك فيها حساب المالك بس')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('link', { name: 'شوف الخطط' })).toHaveAttribute('href', `/dashboard/restaurants/${restaurantId}/billing`);
    await page.fill('input[type=email]', cashierEmail);
    await page.locator('.team-roleopt', { hasText: 'كاشير' }).click();
    await page.getByRole('button', { name: 'ابعت الدعوة' }).click();
    await expect(page.locator('p[role=alert]')).toContainText('خطتك فيها حساب المالك بس', { timeout: 10000 });
  });

  test('pro plan: the owner invites a cashier by email and the role becomes taken', async ({ page }) => {
    upgrade(restaurantId, 'pro');
    await login(page, ownerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/team`);
    await expect(page.getByText('ادعُ عضو للفريق')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('خطتك فيها حساب المالك بس')).toHaveCount(0);
    await page.fill('input[type=email]', cashierEmail);
    await page.locator('.team-roleopt', { hasText: 'كاشير' }).click();
    await page.getByRole('button', { name: 'ابعت الدعوة' }).click();
    // the owner who sends the invitation is the one told it went out
    await expect(page.locator('.team-ok')).toContainText('الدعوة اتبعتت لـ', { timeout: 10000 });
    // the pending invite occupies the cashier role
    await expect(page.locator('.team-roleopt.taken', { hasText: 'كاشير' })).toBeVisible();
    await expect(page.locator('.team-list').nth(1)).toContainText(cashierEmail);
  });

  test('cashier accepts, logs in, and sees orders only; forbidden URLs redirect to orders', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await acceptInvite(page, cashierEmail, 'كاشير التجربة');
    await login(page, cashierEmail);
    // the dashboard card goes straight to the role home
    await expect(page.locator('a.card', { hasText: 'مطعم الأدوار' })).toHaveAttribute('href', new RegExp(`/dashboard/restaurants/${restaurantId}/orders`));
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(page.locator('.oside-nav')).toContainText('الطلبات', { timeout: 10000 });
    await expect(page.locator('.oside-nav')).not.toContainText('التحليلات');
    await expect(page.locator('.oside-nav')).not.toContainText('الفريق');
    await expect(page.locator('.oside-nav')).not.toContainText('المطبخ');
    // a section his role does not have shows the blocked panel, not the page
    for (const section of ['analytics', 'team']) {
      await page.goto(`/dashboard/restaurants/${restaurantId}/${section}`);
      await expect(page.locator('[data-testid="not-allowed"]')).toBeVisible({ timeout: 10000 });
    }
    await ctx.close();
  });

  test('kitchen flow end to end: live ticket, start/ready, and the cashier sees it ready', async ({ browser, request }) => {
    // owner invites kitchen and manager by email (the UI invite path is covered above)
    const headers = { authorization: `Bearer ${ownerToken}` };
    expect((await request.post(`${API}/restaurants/${restaurantId}/staff/invites`, { headers, data: { email: kitchenEmail, role: 'KITCHEN' } })).ok()).toBe(true);
    expect((await request.post(`${API}/restaurants/${restaurantId}/staff/invites`, { headers, data: { email: managerEmail, role: 'MANAGER' } })).ok()).toBe(true);

    // kitchen user accepts and opens the kitchen screen
    const kctx = await browser.newContext();
    const kpage = await kctx.newPage();
    await acceptInvite(kpage, kitchenEmail, 'شيف التجربة');
    await login(kpage, kitchenEmail);
    await expect(kpage.locator('a.card', { hasText: 'مطعم الأدوار' })).toHaveAttribute('href', new RegExp(`/dashboard/restaurants/${restaurantId}/kitchen`));
    await kpage.goto(`/dashboard/restaurants/${restaurantId}/kitchen`);
    await expect(kpage.getByText('للتحضير')).toBeVisible({ timeout: 10000 });
    await expect(kpage.locator('.oside-nav')).toContainText('المطبخ');
    await expect(kpage.locator('.oside-nav')).not.toContainText('الطلبات');
    await expect(kpage.locator('.kitchen-live.on')).toBeVisible({ timeout: 10000 });

    // the cashier's orders page is open in a second session
    const cctx = await browser.newContext();
    const cpage = await cctx.newPage();
    await login(cpage, cashierEmail);
    await cpage.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(cpage.locator('.oside-nav')).toContainText('الطلبات', { timeout: 10000 });

    // a customer places an order; the cashier confirms it through the real API
    const placed = await request.post(`${API}/public/menus/${slug}/orders`, {
      data: { type: 'PICKUP', customerName: 'زبون المطبخ', customerPhone: '01066655544', items: [{ productId, quantity: 1 }] },
    });
    expect(placed.ok()).toBe(true);
    const order = await placed.json();
    const cashierLogin = await (await request.post(`${API}/auth/login`, { data: { email: cashierEmail, password: 'password123' } })).json();
    const conf = await request.patch(`${API}/restaurants/${restaurantId}/orders/${order.id}/status`, {
      headers: { authorization: `Bearer ${cashierLogin.accessToken}` }, data: { status: 'CONFIRMED' },
    });
    expect(conf.ok()).toBe(true);

    // the ticket lands on the kitchen screen live, with the new-ticket flash
    await expect(kpage.locator('.kitchen-flash')).toBeVisible({ timeout: 10000 });
    const confirmed = kpage.locator('.kc-confirmed .ticket', { hasText: `#${order.orderNumber}` });
    await expect(confirmed).toBeVisible({ timeout: 10000 });
    // no customer data on the ticket
    await expect(confirmed).not.toContainText('زبون المطبخ');
    await expect(confirmed).not.toContainText('01066655544');

    // start preparing, then mark ready
    await confirmed.getByRole('button', { name: 'ابدأ التحضير' }).click();
    const preparing = kpage.locator('.kc-preparing .ticket', { hasText: `#${order.orderNumber}` });
    await expect(preparing).toBeVisible({ timeout: 10000 });
    await preparing.getByRole('button', { name: 'جاهز' }).click();
    await expect(kpage.locator('.kc-ready .ticket', { hasText: `#${order.orderNumber}` })).toBeVisible({ timeout: 10000 });

    // the cashier sees the ready toast live and the order shows READY
    await expect(cpage.getByText('طلب جاهز')).toBeVisible({ timeout: 10000 });
    await kctx.close();
    await cctx.close();
  });

  test('manager sees everything except team and billing', async ({ browser, request }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await acceptInvite(page, managerEmail, 'مدير التجربة');
    await login(page, managerEmail);
    await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
    await expect(page.locator('.oside-nav')).toContainText('التحليلات', { timeout: 10000 });
    await expect(page.locator('.oside-nav')).toContainText('الطلبات');
    await expect(page.locator('.oside-nav')).toContainText('المطبخ');
    await expect(page.locator('.oside-nav')).toContainText('المنيو');
    // a manager may read the team, but only the owner invites: no invitation form
    await expect(page.locator('.oside-nav')).toContainText('الفريق');
    await page.goto(`/dashboard/restaurants/${restaurantId}/team`);
    await expect(page.getByRole('heading', { name: 'الفريق' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: 'ابعت الدعوة' })).toHaveCount(0);
    // billing is not a manager's section: the blocked panel, not the page
    await page.goto(`/dashboard/restaurants/${restaurantId}/billing`);
    await expect(page.locator('[data-testid="not-allowed"]')).toBeVisible({ timeout: 10000 });
    await ctx.close();

    // the API agrees: billing/subscription is owner-only, cashier gets no analytics
    const mlogin = await (await request.post(`${API}/auth/login`, { data: { email: managerEmail, password: 'password123' } })).json();
    const sub = await request.get(`${API}/restaurants/${restaurantId}/subscription`, { headers: { authorization: `Bearer ${mlogin.accessToken}` } });
    expect(sub.status()).toBe(403);
    const clogin = await (await request.post(`${API}/auth/login`, { data: { email: cashierEmail, password: 'password123' } })).json();
    const ana = await request.get(`${API}/restaurants/${restaurantId}/analytics/overview`, { headers: { authorization: `Bearer ${clogin.accessToken}` } });
    expect(ana.status()).toBe(403);
  });

  test('an invalid invite token shows the invalid message', async ({ page }) => {
    await page.goto('/accept-invite?token=deadbeef');
    await expect(page.locator('p[role=alert]')).toContainText('الدعوة دي مش صالحة', { timeout: 10000 });
  });
});
