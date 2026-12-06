import { test, expect, APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const DB = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas' };
const script = (f: string, ...a: string[]) => execFileSync(process.execPath, [path.resolve(__dirname, f), ...a], { env: DB }).toString();
const repoScript = (f: string, ...a: string[]) =>
  execFileSync(process.execPath, [path.resolve(__dirname, '../../../scripts', f), ...a], { env: DB, cwd: path.resolve(__dirname, '../../..') }).toString();

/**
 * Who can read and write what, executed against the real API and the real DB.
 * Every line is a check; the whole matrix is printed at the end so a partial
 * run still says what was proven. Soft assertions: one wrong answer does not
 * hide the other fifty.
 */

type Row = { ok: boolean; info?: boolean; area: string; who: string; what: string; want: string; got: string };
const rows: Row[] = [];

function record(area: string, who: string, what: string, want: string, got: string) {
  // "question" rows are observations, not pass/fail; a comma list means any of them is fine
  const info = want === 'question';
  const ok = info || want.split(',').map((w) => w.trim()).includes(got);
  rows.push({ ok, info, area, who, what, want, got } as Row);
  if (!info) expect.soft(ok, `${area} / ${who} / ${what}: want ${want}, got ${got}`).toBe(true);
}

const code = async (r: Promise<import('@playwright/test').APIResponse>) => String((await r).status());

test('who sees what: roles x data, executed', async ({ request, browser }) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const mk = (name: string) => `pw-mx-${name}-${stamp}@test.com`;
  const emails = {
    owner: mk('owner'), manager: mk('manager'), cashier: mk('cashier'), kitchen: mk('kitchen'),
    courier: mk('courier'), courier2: mk('courier2'), other: mk('other'), freeOwner: mk('free'),
  };
  for (const e of Object.values(emails)) {
    await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: e.split('@')[0] } });
  }
  const login = async (email: string) =>
    (await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json()).accessToken as string;
  const T: Record<string, string> = {};
  for (const [k, e] of Object.entries(emails)) T[k] = await login(e);
  const H = (k: string) => ({ authorization: `Bearer ${T[k]}` });

  /* ---------- two restaurants ---------- */
  const A = await (await request.post(`${API}/restaurants`, { headers: H('owner'), data: { name: `مطعم أ ${stamp}` } })).json();
  const B = await (await request.post(`${API}/restaurants`, { headers: H('other'), data: { name: `مطعم ب ${stamp}` } })).json();
  const C = await (await request.post(`${API}/restaurants`, { headers: H('freeOwner'), data: { name: `مطعم ج ${stamp}` } })).json();
  script('upgrade-plan.mjs', A.id, 'pro');

  const menu = await (await request.post(`${API}/restaurants/${A.id}/menus`, { headers: H('owner'), data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${A.id}/menus/${menu.id}/categories`, { headers: H('owner'), data: { name: 'أطباق' } })).json();
  const prod = await (await request.post(`${API}/restaurants/${A.id}/categories/${cat.id}/products`, { headers: H('owner'), data: { name: 'كبسة', basePrice: 180 } })).json();
  const zone = await (await request.post(`${API}/restaurants/${A.id}/delivery-zones`, { headers: H('owner'), data: { name: 'سموحة', fee: 15, minOrder: 50, etaMinutes: 35 } })).json();
  expect((await request.post(`${API}/restaurants/${A.id}/menus/${menu.id}/publish`, { headers: H('owner') })).ok()).toBe(true);
  for (const [k, role] of [['manager', 'MANAGER'], ['cashier', 'CASHIER'], ['kitchen', 'KITCHEN'], ['courier', 'COURIER'], ['courier2', 'COURIER']] as const) {
    script('add-member.mjs', A.id, emails[k], role);
  }
  const staff = await (await request.get(`${API}/restaurants/${A.id}/staff`, { headers: H('owner') })).json();
  const courierRow = staff.members.find((m: { email: string }) => m.email === emails.courier);

  /* ---------- orders ---------- */
  const place = async (phone = '01099887766') => {
    const r = await request.post(`${API}/public/menus/${A.slug}/orders`, {
      data: {
        type: 'DELIVERY', customerName: 'منى سعيد', customerPhone: phone, customerAddress: '١٢ شارع سعد زغلول',
        deliveryZoneId: zone.id, items: [{ productId: prod.id, quantity: 1 }],
      },
    });
    if (!r.ok()) console.log('PLACE FAIL', r.status(), (await r.text()).slice(0, 300));
    expect(r.ok()).toBe(true);
    return r.json();
  };
  const setStatus = (orderId: string, status: string, k = 'owner') =>
    request.patch(`${API}/restaurants/${A.id}/orders/${orderId}/status`, { headers: H(k), data: { status } });

  // one phone per order: the public endpoint caps open orders per phone
  const oNew = await place('01099887701');
  const oK = await place('01099887702');
  const oReady = await place('01099887703');
  const oDone = await place('01099887704');
  for (const s of ['CONFIRMED', 'PREPARING', 'READY']) expect((await setStatus(oReady.id, s)).ok()).toBe(true);
  expect((await request.patch(`${API}/restaurants/${A.id}/orders/${oReady.id}/courier-assignment`, { headers: H('owner'), data: { courierUserId: courierRow.userId } })).ok()).toBe(true);
  for (const s of ['CONFIRMED', 'PREPARING', 'READY']) expect((await setStatus(oDone.id, s)).ok()).toBe(true);
  expect((await request.patch(`${API}/restaurants/${A.id}/orders/${oDone.id}/courier-assignment`, { headers: H('owner'), data: { courierUserId: courierRow.userId } })).ok()).toBe(true);
  expect((await request.patch(`${API}/restaurants/${A.id}/courier/orders/${oDone.id}/status`, { headers: H('courier'), data: { status: 'OUT_FOR_DELIVERY' } })).ok()).toBe(true);
  expect((await request.patch(`${API}/restaurants/${A.id}/courier/orders/${oDone.id}/status`, { headers: H('courier'), data: { status: 'COMPLETED', collectedMethod: 'CASH' } })).ok()).toBe(true);

  /* ---------- orders: read ---------- */
  const ordersWho: Array<[string, string, string]> = [
    ['owner', '200', '200'], ['manager', '200', '200'], ['cashier', '200', '200'], ['kitchen', '200', '200'],
    ['courier', '403', '403'], ['other', '403,404', '403,404'],
  ];
  for (const [k, want] of ordersWho) {
    record('orders:list', k, 'GET /orders', want, await code(request.get(`${API}/restaurants/${A.id}/orders`, { headers: H(k) })));
  }
  record('orders:list', 'no token', 'GET /orders', '401', await code(request.get(`${API}/restaurants/${A.id}/orders`)));
  for (const [k, want] of [['courier', '403'], ['other', '403,404']] as const) {
    record('orders:detail', k, 'GET /orders/:id', want, await code(request.get(`${API}/restaurants/${A.id}/orders/${oNew.id}`, { headers: H(k) })));
  }

  /* ---------- orders: write ---------- */
  record('orders:status', 'cashier', 'PATCH NEW -> CONFIRMED', '200', await code(setStatus(oK.id, 'CONFIRMED', 'cashier')));
  record('orders:status', 'kitchen', 'PATCH CONFIRMED (not a kitchen move)', '403', await code(setStatus(oK.id, 'CONFIRMED', 'kitchen')));
  record('orders:status', 'kitchen', 'PATCH CONFIRMED -> PREPARING', '200', await code(setStatus(oK.id, 'PREPARING', 'kitchen')));
  record('orders:status', 'cashier', 'PATCH back to PREPARING', '400', await code(setStatus(oK.id, 'PREPARING', 'cashier')));
  record('orders:status', 'courier', 'PATCH staff status READY', '403', await code(setStatus(oK.id, 'READY', 'courier')));
  record('orders:status', 'kitchen', 'PATCH PREPARING -> READY', '200', await code(setStatus(oK.id, 'READY', 'kitchen')));
  record('orders:detail', 'kitchen', 'GET /orders/:id while cooking', '200', await code(request.get(`${API}/restaurants/${A.id}/orders/${oK.id}`, { headers: H('kitchen') })));
  record('orders:assign', 'kitchen', 'assign courier', '403', await code(request.patch(`${API}/restaurants/${A.id}/orders/${oK.id}/courier-assignment`, { headers: H('kitchen'), data: { courierUserId: courierRow.userId } })));
  // Changing the courier is an edit: a cashier needs the restaurant's edit password,
  // and with none set the API refuses the change instead of letting it through.
  await request.put(`${API}/restaurants/${A.id}/order-edit-password`, { headers: H('owner'), data: { password: 'edit1234' } });
  record('orders:assign', 'cashier', 'assign courier', '200', await code(request.patch(`${API}/restaurants/${A.id}/orders/${oK.id}/courier-assignment`, { headers: H('cashier'), data: { courierUserId: courierRow.userId, editPassword: 'edit1234' } })));
  record('orders:assign', 'other restaurant', 'assign courier on A', '403,404', await code(request.patch(`${API}/restaurants/${A.id}/orders/${oK.id}/courier-assignment`, { headers: H('other'), data: { courierUserId: courierRow.userId } })));

  /* ---------- chat ---------- */
  record('chat:staff', 'cashier', 'GET order chat', '200', await code(request.get(`${API}/restaurants/${A.id}/orders/${oReady.id}/chat`, { headers: H('cashier') })));
  record('chat:staff', 'kitchen', 'GET order chat', '403', await code(request.get(`${API}/restaurants/${A.id}/orders/${oReady.id}/chat`, { headers: H('kitchen') })));
  record('chat:staff', 'cashier', 'POST message', '201', await code(request.post(`${API}/restaurants/${A.id}/orders/${oReady.id}/chat`, { headers: H('cashier'), data: { text: 'طلبك جاهز' } })));
  record('chat:mute', 'manager', 'mute customer side', '200', await code(request.patch(`${API}/restaurants/${A.id}/orders/${oReady.id}/chat/mute`, { headers: H('manager'), data: { side: 'CUSTOMER', muted: false } })));
  record('chat:mute', 'cashier', 'mute customer side', '403', await code(request.patch(`${API}/restaurants/${A.id}/orders/${oReady.id}/chat/mute`, { headers: H('cashier'), data: { side: 'CUSTOMER', muted: false } })));
  record('chat:courier', 'courier', 'GET own order chat', '200', await code(request.get(`${API}/restaurants/${A.id}/courier/orders/${oReady.id}/chat`, { headers: H('courier') })));
  record('chat:courier', 'courier', 'GET chat of an order not his', '403,404', await code(request.get(`${API}/restaurants/${A.id}/courier/orders/${oNew.id}/chat`, { headers: H('courier') })));
  record('chat:courier', 'kitchen', 'POST as courier', '403', await code(request.post(`${API}/restaurants/${A.id}/courier/orders/${oReady.id}/chat`, { headers: H('kitchen'), data: { text: 'x' } })));

  /* ---------- courier surface ---------- */
  record('courier:board', 'courier', 'GET own board', '200', await code(request.get(`${API}/restaurants/${A.id}/courier/orders`, { headers: H('courier') })));
  const kitchenBoard = await request.get(`${API}/restaurants/${A.id}/courier/orders`, { headers: H('kitchen') });
  const kitchenBoardBody = kitchenBoard.ok() ? await kitchenBoard.json() : null;
  record('courier:board', 'kitchen', 'GET courier board', '403', kitchenBoard.ok() ? `200 with ${Array.isArray(kitchenBoardBody) ? kitchenBoardBody.length : '?'} orders` : String(kitchenBoard.status()));
  record('courier:profile', 'courier', 'GET own profile', '200', await code(request.get(`${API}/restaurants/${A.id}/courier/profile`, { headers: H('courier') })));
  record('courier:profile', 'owner', 'GET a courier profile', '403', await code(request.get(`${API}/restaurants/${A.id}/courier/profile`, { headers: H('owner') })));
  record('courier:profile', 'owner', 'set a courier number', '403', await code(request.patch(`${API}/restaurants/${A.id}/courier/profile`, { headers: H('owner'), data: { phone: '01000000000', sharePhone: true } })));
  record('courier:profile', 'courier', 'set own number + share', '200', await code(request.patch(`${API}/restaurants/${A.id}/courier/profile`, { headers: H('courier'), data: { phone: '01005556677', sharePhone: true } })));
  record('courier:status', 'courier', 'set status on an order not his', '403,404', await code(request.patch(`${API}/restaurants/${A.id}/courier/orders/${oNew.id}/status`, { headers: H('courier'), data: { status: 'OUT_FOR_DELIVERY' } })));
  record('courier:status', 'kitchen', 'set status through the courier door', '403', await code(request.patch(`${API}/restaurants/${A.id}/courier/orders/${oReady.id}/status`, { headers: H('kitchen'), data: { status: 'COMPLETED' } })));

  /* ---------- reports, team, plans, console ---------- */
  record('couriers:list', 'cashier', 'GET /couriers', '200', await code(request.get(`${API}/restaurants/${A.id}/couriers`, { headers: H('cashier') })));
  record('couriers:list', 'kitchen', 'GET /couriers', '403', await code(request.get(`${API}/restaurants/${A.id}/couriers`, { headers: H('kitchen') })));
  record('reports:collected', 'manager', 'GET /couriers/summary', '200', await code(request.get(`${API}/restaurants/${A.id}/couriers/summary`, { headers: H('manager') })));
  record('reports:collected', 'cashier', 'GET /couriers/summary', '403', await code(request.get(`${API}/restaurants/${A.id}/couriers/summary`, { headers: H('cashier') })));
  record('reports:collected', 'other restaurant', 'GET summary on A', '403,404', await code(request.get(`${API}/restaurants/${A.id}/couriers/summary`, { headers: H('other') })));
  record('analytics', 'manager', 'GET overview', '200', await code(request.get(`${API}/restaurants/${A.id}/analytics/overview`, { headers: H('manager') })));
  record('analytics', 'cashier', 'GET overview', '403', await code(request.get(`${API}/restaurants/${A.id}/analytics/overview`, { headers: H('cashier') })));
  record('analytics', 'other restaurant', 'GET overview on A', '403,404', await code(request.get(`${API}/restaurants/${A.id}/analytics/overview`, { headers: H('other') })));
  record('team', 'owner', 'GET /staff', '200', await code(request.get(`${API}/restaurants/${A.id}/staff`, { headers: H('owner') })));
  record('team', 'manager', 'GET /staff', '403', await code(request.get(`${API}/restaurants/${A.id}/staff`, { headers: H('manager') })));
  record('team', 'manager', 'invite a cashier', '403', await code(request.post(`${API}/restaurants/${A.id}/staff/invites`, { headers: H('manager'), data: { email: `pw-inv-${stamp}@test.com`, role: 'CASHIER' } })));
  record('billing', 'owner', 'GET subscription', '200', await code(request.get(`${API}/restaurants/${A.id}/subscription`, { headers: H('owner') })));
  record('billing', 'manager', 'GET subscription', '403', await code(request.get(`${API}/restaurants/${A.id}/subscription`, { headers: H('manager') })));
  record('menu:write', 'manager', 'PATCH product price', '200', await code(request.patch(`${API}/restaurants/${A.id}/products/${prod.id}`, { headers: H('manager'), data: { basePrice: 185 } })));
  record('menu:write', 'cashier', 'PATCH product price', '403', await code(request.patch(`${API}/restaurants/${A.id}/products/${prod.id}`, { headers: H('cashier'), data: { basePrice: 190 } })));
  record('menu:write', 'other restaurant', 'PATCH product price on A', '403,404', await code(request.patch(`${API}/restaurants/${A.id}/products/${prod.id}`, { headers: H('other'), data: { basePrice: 1 } })));

  /* super admin */
  // make-admin.mjs refuses a well-known password and generates one it prints once,
  // so the test brings its own account with a password it knows.
  const adminEmail = `pw-admin-${stamp}@menusaas.local`;
  const adminPassword = 'pw-admin-secret-123';
  repoScript('make-admin.mjs', '--email', adminEmail, '--password', adminPassword);
  T.admin = (await (await request.post(`${API}/auth/login`, { data: { email: adminEmail, password: adminPassword } })).json()).accessToken as string;
  record('console', 'super admin', 'GET /admin/restaurants', '200', await code(request.get(`${API}/admin/restaurants`, { headers: H('admin') })));
  record('console', 'owner', 'GET /admin/restaurants', '403', await code(request.get(`${API}/admin/restaurants`, { headers: H('owner') })));
  record('console', 'manager', 'GET /admin/users', '403', await code(request.get(`${API}/admin/users`, { headers: H('manager') })));

  /* ---------- plan limits ---------- */
  record('plans', 'free owner', 'invite a courier (limit 0)', '403', await code(request.post(`${API}/restaurants/${C.id}/staff/invites`, { headers: H('freeOwner'), data: { email: `pw-cl-${stamp}@test.com`, role: 'COURIER' } })));
  // Pro carries two courier seats, and A already has both filled, so the third is
  // refused; B is pro with no couriers yet and takes the invitation.
  script('upgrade-plan.mjs', B.id, 'pro');
  record('plans', 'pro owner', 'invite a courier (seats free)', '201', await code(request.post(`${API}/restaurants/${B.id}/staff/invites`, { headers: H('other'), data: { email: `pw-cl2-${stamp}@test.com`, role: 'COURIER' } })));
  record('plans', 'pro owner', 'invite a third courier (2 of 2 seats used)', '403', await code(request.post(`${API}/restaurants/${A.id}/staff/invites`, { headers: H('owner'), data: { email: `pw-cl3-${stamp}@test.com`, role: 'COURIER' } })));

  /* ---------- customer side ---------- */
  const lookup = (orderNumber: number, phone?: string) =>
    request.get(`${API}/public/menus/${A.slug}/orders/${orderNumber}${phone ? `?phone=${encodeURIComponent(phone)}` : ''}`);
  record('customer', 'with the right phone', 'GET own order', '200', await code(lookup(oNew.orderNumber, '01099887701')));
  record('customer', 'with a wrong phone', 'GET someone order', '404,403', await code(lookup(oNew.orderNumber, '01000000000')));
  record('customer', 'with no phone', 'GET an order', '400,404', await code(lookup(oNew.orderNumber)));
  const cancelFirst = await request.post(`${API}/public/menus/${A.slug}/orders/${oNew.orderNumber}/cancel`, { data: { customerPhone: '01099887701' } });
  record('customer', 'owner of a new order', 'cancel it', '201', String(cancelFirst.status()));
  record('customer', 'owner of a cancelled order', 'cancel it again', '400', await code(request.post(`${API}/public/menus/${A.slug}/orders/${oNew.orderNumber}/cancel`, { data: { customerPhone: '01099887701' } })));
  const cancelled = await (await lookup(oNew.orderNumber, '01099887701')).json();
  record('customer', 'cancelled order', 'read the status', 'CANCELLED', cancelled.status ?? 'missing');
  const doneLookup = await (await lookup(oDone.orderNumber, '01099887704')).json();
  record('customer', 'completed order', 'chat token withheld', 'none', doneLookup.chatToken ? 'token' : 'none');
  record('customer', 'cancelled order', 'cancel a started order', '400', await code(request.post(`${API}/public/menus/${A.slug}/orders/${oK.orderNumber}/cancel`, { data: { customerPhone: '01099887702' } })));

  /* ---------- data correctness against the DB ---------- */
  const db = new Client({ host: 'localhost', port: 5433, user: 'postgres', password: 'postgres', database: 'menusaas' });
  await db.connect();
  try {
    const q = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
    const [doneRow] = await q('SELECT total, "deliveryFee" FROM "Order" WHERE id = $1', [oDone.id]);
    const [itemsSum] = await q('SELECT COALESCE(SUM("unitPrice" * quantity), 0) AS s FROM "OrderItem" WHERE "orderId" = $1', [oDone.id]);
    const expectedTotal = Number(itemsSum.s) + Number(doneRow.deliveryFee);
    record('money', 'order total', 'DB total = items + fee', String(expectedTotal), String(Number(doneRow.total)));
    const apiOrders = await (await request.get(`${API}/restaurants/${A.id}/orders`, { headers: H('owner') })).json();
    const apiDone = apiOrders.find((o: { id: string }) => o.id === oDone.id);
    record('money', 'order total', 'API total = DB total', String(Number(doneRow.total)), String(Number(apiDone?.total ?? -1)));

    const [cash] = await q(`SELECT COALESCE(SUM(total),0) AS s FROM "Order" WHERE "restaurantId" = $1 AND status = 'COMPLETED' AND "collectedMethod" = 'CASH'`, [A.id]);
    const summary = await (await request.get(`${API}/restaurants/${A.id}/couriers/summary`, { headers: H('manager') })).json();
    const summaryCash = Number((summary.couriers ?? []).reduce((n: number, c: { collected?: { cashToHandIn?: number } }) => n + (c.collected?.cashToHandIn ?? 0), 0));
    console.log('SUMMARY SHAPE', JSON.stringify(summary).slice(0, 600));
    record('money', 'collected report', 'cash on the report = cash in the DB', String(Number(cash.s)), String(summaryCash));
  record('money', 'collected report', 'totals.collected = cash in the DB', String(Number(cash.s)), String(Number(summary.totals?.collected ?? -1)));
  record('money', 'collected report', 'method split names CASH', 'CASH', String((summary.couriers ?? [])[0]?.collected?.methods?.[0]?.method ?? 'missing'));

    const [logRow] = await q(`SELECT at FROM "OrderStatusLog" WHERE "orderId" = $1 AND status = 'READY' ORDER BY at DESC LIMIT 1`, [oDone.id]);
    const board = await (await request.get(`${API}/restaurants/${A.id}/courier/orders`, { headers: H('courier') })).json();
    console.log('BOARD SHAPE', JSON.stringify(board).slice(0, 900));
    const doneCard = (Array.isArray(board) ? board : []).find((o: { id: string }) => o.id === oDone.id) ?? board?.history?.find?.((o: { id: string }) => o.id === oDone.id);
    const boardReady = doneCard?.timeline?.readyAt ?? null;
    record('courier numbers', 'timeline', 'board readyAt = status log READY', 'same minute', logRow && boardReady ? (new Date(logRow.at).toISOString().slice(0, 16) === new Date(boardReady).toISOString().slice(0, 16) ? 'same minute' : `${logRow.at} vs ${boardReady}`) : 'missing');

    const profile = await (await request.get(`${API}/restaurants/${A.id}/courier/profile`, { headers: H('courier') })).json();
    const [todayAgg] = await q(`SELECT COUNT(*)::int AS delivered, COALESCE(SUM(total),0) AS cash FROM "Order" WHERE "restaurantId" = $1 AND "courierUserId" = $2 AND status = 'COMPLETED' AND "collectedMethod" = 'CASH' AND "collectedAt"::date = (now() AT TIME ZONE 'Africa/Cairo')::date`, [A.id, courierRow.userId]);
    record('courier numbers', 'today card', 'delivered count = DB', String(todayAgg.delivered), String(profile?.today?.delivered ?? -1));
    record('courier numbers', 'today card', 'cash in hand = DB', String(Number(todayAgg.cash)), String(Number(profile?.today?.cashCollected ?? -1)));

    const ownerSeesPhone = apiOrders.some((o: { customerPhone?: string }) => !!o.customerPhone);
    record('data:customer phone', 'owner', 'orders list carries the phone', 'shows it', ownerSeesPhone ? 'shows it' : 'hidden');
    const kList = await (await request.get(`${API}/restaurants/${A.id}/orders`, { headers: H('kitchen') })).json();
    const kLeaks = kList.filter((o: Record<string, unknown>) => o.customerPhone || o.customerAddress || o.total || o.subtotal);
    record('data:customer phone', 'kitchen', 'own list has no phone, address or money', 'none', kLeaks.length ? `leaks ${JSON.stringify(kLeaks[0]).slice(0, 80)}` : 'none');
    const kDetail = await (await request.get(`${API}/restaurants/${A.id}/orders/${oK.id}`, { headers: H('kitchen') })).json();
    record('data:customer phone', 'kitchen', 'own detail has no phone or money', 'none', kDetail.customerPhone || kDetail.total ? 'leaks' : 'none');
  } finally {
    await db.end();
  }

  /* ---------- browser: what each actually sees ---------- */
  const seen = async (k: string, url: string, probe: string) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(([a, r]) => { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); }, [T[k], '']);
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForTimeout(2500);
    const text = await page.locator('body').innerText();
    await ctx.close();
    return { url: page.url(), has: probe ? text.includes(probe) : false, text };
  };
  const kitchenScreen = await seen('kitchen', `/dashboard/restaurants/${A.id}/orders`, '01099887701');
  record('browser', 'kitchen', 'board shows the customer phone', 'question', kitchenScreen.has ? 'shows it' : 'hidden');
  const cashierCouriers = await seen('cashier', `/dashboard/restaurants/${A.id}/couriers`, 'المحصّل حسب طريقة الدفع');
  record('browser', 'cashier', 'couriers page numbers', 'not seen', cashierCouriers.has ? 'seen' : 'not seen');
  const ownerConsole = await seen('owner', '/admin', 'لوحة المنصة');
  record('browser', 'owner', 'platform console', 'not seen', ownerConsole.has ? 'seen' : 'not seen');

  /* ---------- the matrix ---------- */
  const bad = rows.filter((r) => !r.ok);
  console.log('\n=== ACCESS MATRIX ===');
  for (const r of rows) console.log(`${r.info ? 'INFO' : r.ok ? 'OK ' : 'BAD'} | ${r.area} | ${r.who} | ${r.what} | want ${r.want} | got ${r.got}`);
  console.log(`\n${rows.length - bad.length}/${rows.length} as expected, ${bad.length} to look at`);
});
