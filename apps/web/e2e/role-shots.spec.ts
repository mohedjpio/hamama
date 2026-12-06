import { test, chromium, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Visual evidence pass for staff roles + kitchen screen. Only runs with SHOTS=<dir>; VIDEO=1 records a walkthrough.
const API = 'http://localhost:3001/api/v1';
const API_LOG = '/tmp/pw-api.log';
const OUT = process.env.SHOTS ?? '';
const RUN = Date.now();

function dbWrite(script: string, ...args: string[]) {
  execFileSync(process.execPath, [path.resolve(__dirname, script), ...args], {
    env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' }, stdio: 'pipe',
  });
}

function inviteTokenFor(email: string): string {
  const lines = readFileSync(API_LOG, 'utf8').split('\n')
    .filter((l) => l.includes(`to=${email}`) && l.includes('accept-invite?token='));
  const m = lines[lines.length - 1]?.match(/accept-invite\?token=([a-f0-9]+)/);
  return m?.[1] ?? '';
}

async function registerAndToken(request: APIRequestContext, email: string, name: string) {
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name } });
  return (await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json()) as { accessToken: string; refreshToken: string };
}

async function authedPage(browser: Browser, tokens: { accessToken: string; refreshToken: string }, vp: 'desktop' | 'mobile', video = false) {
  const size = vp === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 };
  const ctx = await browser.newContext({
    viewport: size, isMobile: vp === 'mobile', hasTouch: vp === 'mobile',
    ...(video ? { recordVideo: { dir: `${OUT}/video-${vp}`, size } } : {}),
  });
  await ctx.addInitScript(([a, r]) => {
    try { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); } catch { /* ignore */ }
  }, [tokens.accessToken, tokens.refreshToken]);
  const page = await ctx.newPage();
  return { ctx, page };
}

async function shot(page: Page, name: string, vp: string) {
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${OUT}/${name}-${vp}.png` });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`${name}-${vp} horizontal overflow px: ${sw}`);
}

test('staff roles visual pass', async ({ request }) => {
  test.skip(!OUT, 'SHOTS only');
  test.setTimeout(115000);
  mkdirSync(OUT, { recursive: true });

  // seed: owner + pro restaurant with a full team and orders in every kitchen column
  const ownerEmail = `pw-rshot-owner-${RUN}@test.com`;
  const cashierEmail = `pw-rshot-cashier-${RUN}@test.com`;
  const kitchenEmail = `pw-rshot-kitchen-${RUN}@test.com`;
  const managerEmail = `pw-rshot-manager-${RUN}@test.com`;
  const owner = await registerAndToken(request, ownerEmail, 'مالك التصوير');
  const headers = { authorization: `Bearer ${owner.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الأدوار للتصوير ${RUN}` } })).json();
  const free = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الخطة المجانية ${RUN}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  let pid = '';
  for (let i = 0; i < 4; i++) {
    const p = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: `طبق ${i + 1}`, basePrice: 40 + i * 10 } })).json();
    pid = p.id;
  }
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  dbWrite('upgrade-plan.mjs', rest.id, 'pro');

  const cashier = await registerAndToken(request, cashierEmail, 'كاشير التصوير');
  const manager = await registerAndToken(request, managerEmail, 'مدير التصوير');
  dbWrite('add-member.mjs', rest.id, cashierEmail, 'CASHIER');
  dbWrite('add-member.mjs', rest.id, managerEmail, 'MANAGER');
  // kitchen account comes through a real invite so the accept page can be shot first
  expect((await request.post(`${API}/restaurants/${rest.id}/staff/invites`, { headers, data: { email: kitchenEmail, role: 'KITCHEN' } })).ok()).toBe(true);
  const ktoken = inviteTokenFor(kitchenEmail);
  expect(ktoken).not.toBe('');

  // orders in every kitchen column: 2 confirmed, 1 preparing, 1 ready
  const orderIds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const o = await (await request.post(`${API}/public/menus/${rest.slug}/orders`, {
      data: { type: i % 2 ? 'DELIVERY' : 'PICKUP', customerName: `زبون ${i + 1}`, customerPhone: `0109778100${i}`,
        customerAddress: i % 2 ? 'شارع التحرير ١٢' : undefined,
        customerNotes: i === 0 ? 'من غير بصل' : undefined, items: [{ productId: pid, quantity: 1 + i }] },
    })).json();
    orderIds.push(o.id);
  }
  const setStatus = (id: string, status: string) =>
    request.patch(`${API}/restaurants/${rest.id}/orders/${id}/status`, { headers, data: { status } });
  await setStatus(orderIds[0], 'CONFIRMED');
  await setStatus(orderIds[1], 'CONFIRMED');
  await setStatus(orderIds[2], 'CONFIRMED'); await setStatus(orderIds[2], 'PREPARING');
  await setStatus(orderIds[3], 'CONFIRMED'); await setStatus(orderIds[3], 'PREPARING'); await setStatus(orderIds[3], 'READY');

  const browser = await chromium.launch();

  for (const vp of ['desktop', 'mobile'] as const) {
    // owner: team page with the full team, and the free restaurant's plan-limit card
    const o = await authedPage(browser, owner, vp);
    await o.page.goto(`http://localhost:3100/dashboard/restaurants/${rest.id}/team`);
    await expect(o.page.getByText('ادعُ عضو للفريق')).toBeVisible({ timeout: 10000 });
    await shot(o.page, 'team-owner', vp);
    await o.page.goto(`http://localhost:3100/dashboard/restaurants/${free.id}/team`);
    await expect(o.page.getByText('خطتك فيها حساب المالك بس')).toBeVisible({ timeout: 10000 });
    await shot(o.page, 'team-plan-limit', vp);
    await o.ctx.close();

    // manager: overview with the manager nav (no team)
    const m = await authedPage(browser, manager, vp);
    await m.page.goto(`http://localhost:3100/dashboard/restaurants/${rest.id}/overview`);
    await expect(m.page.locator('.oside-nav')).toContainText('التحليلات', { timeout: 10000 });
    await shot(m.page, 'manager-overview', vp);
    await m.ctx.close();

    // cashier: orders page
    const c = await authedPage(browser, cashier, vp);
    await c.page.goto(`http://localhost:3100/dashboard/restaurants/${rest.id}/orders`);
    await expect(c.page.locator('.oside-nav')).toContainText('الطلبات', { timeout: 10000 });
    await shot(c.page, 'cashier-orders', vp);
    await c.ctx.close();

    // accept-invite page with the real token (before accepting)
    const a = await browser.newContext({ viewport: vp === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }, isMobile: vp === 'mobile', hasTouch: vp === 'mobile' });
    const apage = await a.newPage();
    await apage.goto(`http://localhost:3100/accept-invite?token=${ktoken}`);
    await expect(apage.getByText('انضم للفريق')).toBeVisible({ timeout: 10000 });
    await shot(apage, 'accept-invite', vp);
    await a.close();
  }

  // accept the kitchen invite through the API, then shoot the kitchen screen
  const acc = await request.post(`${API}/invites/accept`, { data: { token: ktoken, name: 'شيف التصوير', password: 'password123' } });
  expect(acc.ok()).toBe(true);
  const kitchen = await (await request.post(`${API}/auth/login`, { data: { email: kitchenEmail, password: 'password123' } })).json() as { accessToken: string; refreshToken: string };

  for (const vp of ['desktop', 'mobile'] as const) {
    const k = await authedPage(browser, kitchen, vp, vp === 'desktop' && !!process.env.VIDEO);
    await k.page.goto(`http://localhost:3100/dashboard/restaurants/${rest.id}/kitchen`);
    // desktop runs first and its walkthrough moves one ticket, so assert 2 there and at least 1 on mobile
    if (vp === 'desktop') await expect(k.page.locator('.kc-confirmed .ticket')).toHaveCount(2, { timeout: 10000 });
    else await expect(k.page.locator('.kc-confirmed .ticket').first()).toBeVisible({ timeout: 10000 });
    await shot(k.page, 'kitchen-board', vp);
    if (vp === 'desktop' && process.env.VIDEO) {
      // walkthrough: sound on, start preparing, mark ready
      await k.page.locator('.kitchen-sound').click();
      await k.page.waitForTimeout(800);
      await k.page.locator('.kc-confirmed .ticket').first().getByRole('button', { name: 'ابدأ التحضير' }).click();
      await k.page.waitForTimeout(1200);
      await k.page.locator('.kc-preparing .ticket').first().getByRole('button', { name: 'جاهز' }).click();
      await k.page.waitForTimeout(1200);
      await k.page.mouse.wheel(0, 400);
      await k.page.waitForTimeout(600);
    }
    await k.ctx.close();
  }

  // cashier watches a ready toast arrive live (video on desktop)
  if (process.env.VIDEO) {
    const c = await authedPage(browser, cashier, 'desktop', true);
    await c.page.goto(`http://localhost:3100/dashboard/restaurants/${rest.id}/orders`);
    await expect(c.page.locator('.oside-nav')).toContainText('الطلبات', { timeout: 10000 });
    const placed = await (await request.post(`${API}/public/menus/${rest.slug}/orders`, {
      data: { type: 'PICKUP', customerName: 'زبون الفيديو', customerPhone: '01066655544', items: [{ productId: pid, quantity: 1 }] },
    })).json();
    await setStatus(placed.id, 'CONFIRMED'); await setStatus(placed.id, 'PREPARING');
    await c.page.waitForTimeout(1200);
    await setStatus(placed.id, 'READY');
    await expect(c.page.getByText('طلب جاهز')).toBeVisible({ timeout: 10000 });
    await c.page.waitForTimeout(1500);
    await c.ctx.close();
  }

  // disabled notice: downgrade to starter, staff sees the notice and nothing was deleted
  dbWrite('upgrade-plan.mjs', rest.id, 'starter');
  for (const vp of ['desktop', 'mobile'] as const) {
    const c = await authedPage(browser, cashier, vp);
    await c.page.goto(`http://localhost:3100/dashboard/restaurants/${rest.id}/orders`);
    await expect(c.page.getByText('الحساب ده متوقف')).toBeVisible({ timeout: 10000 });
    await shot(c.page, 'staff-disabled', vp);
    await c.ctx.close();
  }

  await browser.close();
});
