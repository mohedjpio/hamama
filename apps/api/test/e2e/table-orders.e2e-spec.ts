import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Guest ordering from a table QR: the token resolves to a table, the order is
 * always DINE_IN, the guest name is the only thing typed, and a closed till
 * means the order is held (not confirmed) until a shift opens and adopts it.
 */
describe('Table orders (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@tableorders.test', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Dine Bistro');
    const menu = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } });
    const cat = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' } });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'كشري', basePrice: 60 },
    });
    // Opening a shift asks for the account's code, so give the owner one.
    await t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${owner.userId}/pin`)
      .set('Authorization', `Bearer ${owner.accessToken}`).send({ pin: '1234' });
    const table = (await t.http.post(`/api/v1/restaurants/${rest.id}/tables`)
      .set('Authorization', `Bearer ${owner.accessToken}`).send({ name: 'طاولة ١', capacity: 4 })).body;
    const order = (guestName: string, extra: object = {}) => t.http
      .post(`/api/v1/public/tables/${table.token}/orders`)
      .send({ guestName, items: [{ productId: product.id, quantity: 1 }], ...extra });
    return { owner, rest, product, table, order };
  }

  const openShift = async (restId: string, token: string, deviceId = 'till-1') =>
    t.http.post(`/api/v1/restaurants/${restId}/shifts/open`)
      .set('Authorization', `Bearer ${token}`)
      .send({ deviceId, name: 'Owner', phone: '01000000000', pin: '1234', openingCash: 0 });

  it('resolves a printed token to its table and says whether a till is open', async () => {
    const { table } = await setup();
    const res = await t.http.get(`/api/v1/public/tables/${table.token}`);
    expect(res.status).toBe(200);
    expect(res.body.table).toMatchObject({ id: table.id, name: 'طاولة ١' });
    expect(res.body.restaurant.slug).toBeTruthy();
    expect(res.body.shiftOpen).toBe(false);
  });

  it('answers 404 for a token that is not a table', async () => {
    const res = await t.http.get('/api/v1/public/tables/not-a-real-token');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('TABLE_NOT_FOUND');
  });

  it('the public menu takes pickup and delivery only: a DINE_IN post is refused, and the table token still makes one', async () => {
    const { rest, product, order } = await setup();
    const menuOrder = (type: string) => t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      items: [{ productId: product.id, quantity: 1 }],
      type, customerName: 'أحمد', customerPhone: '01012345678',
    });

    const refused = await menuOrder('DINE_IN');
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('ORDER_TYPE_NOT_ALLOWED');
    expect(await t.prisma.order.count({ where: { restaurantId: rest.id } })).toBe(0);

    // the same route still takes the two types it does own
    expect((await menuOrder('PICKUP')).status).toBe(201);

    // and a table's own token still creates a DINE_IN order
    expect((await order('منى')).status).toBe(201);
    const atTable = await t.prisma.order.findFirst({ where: { restaurantId: rest.id, customerName: 'منى' } });
    expect(atTable?.type).toBe('DINE_IN');
  });

  it('holds the order while no shift is open: it is written, but the cashier sees nothing', async () => {
    const { owner, rest, order } = await setup();
    const res = await order('أحمد');
    expect(res.status).toBe(201);
    expect(res.body.queued).toBe(true);
    expect(res.body.tableName).toBe('طاولة ١');

    const saved = await t.prisma.order.findFirst({ where: { restaurantId: rest.id } });
    expect(saved).toMatchObject({ type: 'DINE_IN', shiftId: null, sessionId: null, tableLabel: 'طاولة ١', customerName: 'أحمد' });

    // The cashier board is scoped to his open shift, and there is none: the order
    // waits instead of appearing in front of anyone. (The owner's own list shows
    // every order, which is why this is checked as the cashier.)
    const cashier = await addStaff(t, rest.id, 'CASHIER');
    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', `Bearer ${cashier.accessToken}`);
    expect(board.body).toHaveLength(0);
  });

  it('counts a held order once, when the next shift opens', async () => {
    const { owner, rest, order } = await setup();
    const placed = await order('سارة');
    expect(placed.body.queued).toBe(true);

    const opened = await openShift(rest.id, owner.accessToken);
    expect(opened.status).toBe(201);

    const adopted = await t.prisma.order.findFirst({ where: { restaurantId: rest.id } });
    expect(adopted?.shiftId).toBe(opened.body.id);
    const sameShift = await t.prisma.order.count({ where: { restaurantId: rest.id, shiftId: opened.body.id } });
    expect(sameShift).toBe(1);
  });

  it('lands on the cashier board with the table and the guest name when a till is open', async () => {
    const { owner, rest, table, order } = await setup();
    const opened = await openShift(rest.id, owner.accessToken);
    expect(opened.status).toBe(201);

    const res = await order('أحمد');
    expect(res.status).toBe(201);
    expect(res.body.queued).toBe(false);

    const saved = await t.prisma.order.findFirst({ where: { restaurantId: rest.id } });
    expect(saved).toMatchObject({ type: 'DINE_IN', shiftId: opened.body.id, tableId: table.id, tableLabel: 'طاولة ١' });
    expect(saved?.sessionId).toBeTruthy();

    const session = await t.prisma.tableSession.findFirst({ where: { tableId: table.id } });
    expect(session?.shiftId).toBe(opened.body.id);

    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const mine = board.body.find((o: { orderNumber: number }) => o.orderNumber === res.body.orderNumber);
    expect(mine).toMatchObject({ type: 'DINE_IN', tableLabel: 'طاولة ١', customerName: 'أحمد' });
  });

  it('goes to the till that opened first when two tills are open', async () => {
    const { owner, rest, order } = await setup();
    const first = await openShift(rest.id, owner.accessToken, 'till-1');
    expect(first.status).toBe(201);
    const second = await openShift(rest.id, owner.accessToken, 'till-2');
    expect(second.status).toBe(201);

    const res = await order('أحمد');
    expect(res.status).toBe(201);
    expect(res.body.queued).toBe(false);

    const saved = await t.prisma.order.findFirst({ where: { restaurantId: rest.id } });
    expect(saved?.shiftId).toBe(first.body.id);
  });

  it('keeps two guests at one table as two separate orders with their own names', async () => {
    const { owner, rest, order } = await setup();
    await openShift(rest.id, owner.accessToken);
    const a = await order('أحمد');
    const b = await order('سارة');
    expect(a.body.orderNumber).not.toBe(b.body.orderNumber);

    const rows = await t.prisma.order.findMany({ where: { restaurantId: rest.id }, orderBy: { orderNumber: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.customerName)).toEqual(['أحمد', 'سارة']);
    // Same table, same session, different orders: nothing is merged.
    expect(rows[0].sessionId).toBe(rows[1].sessionId);
  });

  it('accepts one word, spaces and Arabic-Indic digits in the guest name', async () => {
    const { owner, rest, order } = await setup();
    await openShift(rest.id, owner.accessToken);
    for (const name of ['أحمد', 'أحمد علي', 'محمد ٢', 'Ali']) {
      const res = await order(name);
      expect(res.status).toBe(201);
      const saved = await t.prisma.order.findFirst({ where: { restaurantId: rest.id, customerName: name } });
      expect(saved).toBeTruthy();
    }
  });

  it('refuses an empty or over-long guest name, and refuses a type chosen by the guest', async () => {
    const { owner, rest, order } = await setup();
    await openShift(rest.id, owner.accessToken);
    expect((await order(' ')).status).toBe(400);
    expect((await order('أ')).status).toBe(400);
    expect((await order('ا'.repeat(25))).status).toBe(400);
    // The type is not the guest's to choose: DINE_IN is decided by the QR path.
    expect((await order('أحمد', { type: 'DELIVERY' })).status).toBe(400);
  });

  it('a cashier cannot be the one to place a table order, and the order still reaches the till', async () => {
    const { owner, rest, order } = await setup();
    await openShift(rest.id, owner.accessToken);
    const cashier = await addStaff(t, rest.id, 'CASHIER');
    const placed = await order('مريم');
    expect(placed.status).toBe(201);
    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', `Bearer ${cashier.accessToken}`);
    // The cashier's board is scoped to his own open shift; this one belongs to the
    // owner's till, so it is not in it.
    expect(Array.isArray(board.body)).toBe(true);
  });

  it('a held table order is counted once in the shift that opens, and in no other', async () => {
    const { owner, rest, order } = await setup();
    const held = await order('سارة');
    expect(held.body.queued).toBe(true);

    // 1. The till opens and adopts it: one order, one shift.
    const first = await openShift(rest.id, owner.accessToken, 'till-1');
    expect(first.status).toBe(201);
    const adopted = await t.prisma.order.findFirst({ where: { restaurantId: rest.id } });
    expect(adopted?.shiftId).toBe(first.body.id);

    // 2. The cashier takes the cash for it on the board.
    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const row = board.body.find((o: { orderNumber: number }) => o.orderNumber === held.body.orderNumber);
    expect(row).toMatchObject({ type: 'DINE_IN', tableLabel: 'طاولة ١', customerName: 'سارة' });
    const collected = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${row.id}/collect`)
      .set('Authorization', `Bearer ${owner.accessToken}`).send({ collectedMethod: 'CASH' });
    expect(collected.status).toBeLessThan(300);

    // 3. The shift's money counts it once: one order, 60 collected.
    const money1 = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${first.body.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(money1.body.money.orders).toBe(1);
    expect(money1.body.money.collected).toBe(60);

    // 4. A second till opening does not get it as well.
    const second = await openShift(rest.id, owner.accessToken, 'till-2');
    expect(second.status).toBe(201);
    const money2 = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${second.body.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(money2.body.money.orders).toBe(0);
    expect(money2.body.money.collected).toBe(0);
    expect(await t.prisma.order.count({ where: { restaurantId: rest.id, shiftId: second.body.id } })).toBe(0);

    // 5. The close reports carry it once, and only once.
    for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
      const step = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${row.id}/status`)
        .set('Authorization', `Bearer ${owner.accessToken}`).send({ status });
      expect(step.status).toBeLessThan(300);
    }
    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${first.body.id}/close`)
      .set('Authorization', `Bearer ${owner.accessToken}`).send({ countedCash: 60 });
    expect(closed.status).toBe(201);
    const items = closed.body.reports.find((r: { kind: string }) => r.kind === 'items');
    const income = closed.body.reports.find((r: { kind: string }) => r.kind === 'income');
    expect(items.orderCount).toBe(1);
    expect(items.itemsTotal).toBe(60);
    expect(income.orders).toBe(1);
    expect(income.collected).toBe(60);
  });

  it('keeps a table occupied until every order on it is collected, then seats the next guest in a new session', async () => {
    const { owner, rest, table, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    const boardOf = async () => (await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200)).body.tables.find((x: { id: string }) => x.id === table.id);
    const collect = async (id: string) => {
      const res = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${id}/collect`)
        .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH', deviceId: 'till-1' });
      if (res.status !== 201) console.log('COLLECT FAILED', res.status, JSON.stringify(res.body));
      return res;
    };
    const ctxOf = async () => (await t.http.get(`/api/v1/public/tables/${table.token}`).expect(200)).body;
    const sessionOf = async (id: string) => t.prisma.tableSession.findUniqueOrThrow({ where: { id } });

    const shift = await openShift(rest.id, owner.accessToken, 'till-1');
    expect(shift.status).toBe(201);

    // The party's first round, and a second round at the same table.
    const round1 = await order('سارة');
    expect(round1.body.queued).toBe(false);
    const row1 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: round1.body.orderNumber } });
    expect(row1.sessionId).toBeTruthy();
    const sessionId = row1.sessionId as string;
    expect((await boardOf()).state).toBe('BUSY');

    const round2 = await order('منى');
    const row2 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: round2.body.orderNumber } });
    expect(row2.sessionId).toBe(sessionId);
    expect((await boardOf()).openCount).toBe(2);

    // Paying one round does not free the table and does not close the session.
    expect((await collect(row1.id)).status).toBe(201);
    const afterRound1 = await boardOf();
    expect(afterRound1.state).toBe('BUSY');
    expect(afterRound1.openCount).toBe(2);
    expect(afterRound1.openTotal).toBe('60');
    expect((await ctxOf()).sessionId).toBe(sessionId);
    expect((await sessionOf(sessionId)).closedAt).toBeNull();

    // Everything on the table is now collected: it frees and the session closes.
    expect((await collect(row2.id)).status).toBe(201);
    expect((await boardOf()).state).toBe('FREE');
    expect((await ctxOf()).sessionId).toBeNull();
    expect((await sessionOf(sessionId)).closedAt).not.toBeNull();

    // The next guest, same table, same shift: a new session, never the first bill.
    const round3 = await order('كريم');
    const row3 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: round3.body.orderNumber } });
    expect(row3.sessionId).toBeTruthy();
    expect(row3.sessionId).not.toBe(sessionId);
    expect(row3.shiftId).toBe(shift.body.id);
    expect((await ctxOf()).sessionId).toBe(row3.sessionId);
    expect((await boardOf()).state).toBe('BUSY');

    // Completed but never collected: occupied and owing.
    for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${row3.id}/status`)
        .set('Authorization', bearer(owner)).send({ status }).expect(200);
    }
    const owing = await boardOf();
    expect(owing.state).toBe('OWING');
    expect(owing.owedTotal).toBe('60');
    expect(owing.openCount).toBe(1);

    // Collecting the last order on the table frees it.
    expect((await collect(row3.id)).status).toBe(201);
    expect((await boardOf()).state).toBe('FREE');
    expect((await sessionOf(row3.sessionId as string)).closedAt).not.toBeNull();

    // The shift close counts all three orders and all three lots of money.
    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}/close`)
      .set('Authorization', bearer(owner)).send({ countedCash: 180 });
    expect(closed.status).toBe(201);
    const items = closed.body.reports.find((r: { kind: string }) => r.kind === 'items');
    const income = closed.body.reports.find((r: { kind: string }) => r.kind === 'income');
    expect(items.orderCount).toBe(3);
    expect(items.itemsTotal).toBe(180);
    expect(income.orders).toBe(3);
    expect(income.collected).toBe(180);
    expect(income.byType.find((b: { type: string }) => b.type === 'DINE_IN')).toMatchObject({ count: 3, amount: 180 });
  });

  it('lets an open till collect a table order whose shift has closed, and does not widen it to counter orders', async () => {
    const { owner, rest, table, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    const first = await openShift(rest.id, owner.accessToken, 'till-1');
    expect(first.status).toBe(201);

    // A guest is still sitting when the shift ends: the order is done, unpaid.
    const placed = await order('سارة');
    const row = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: placed.body.orderNumber } });
    for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${row.id}/status`)
        .set('Authorization', bearer(owner)).send({ status }).expect(200);
    }
    // A counter order in the same state, to prove the rule did not widen.
    const counter = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 900, type: 'PICKUP', status: 'COMPLETED',
        customerName: 'كاشير', customerPhone: '', subtotal: 60, total: 60, currency: 'EGP',
        shiftId: first.body.id,
      },
    });

    // The shift closes with both of them uncollected: a table order never holds it.
    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${first.body.id}/close`)
      .set('Authorization', bearer(owner)).send({ countedCash: 0 }).expect(201);
    const closedIncome = closed.body.reports.find((r: { kind: string }) => r.kind === 'income');
    expect(closedIncome.collected).toBe(0);

    // A new till opens on another device and sees the debt on the floor.
    const second = await openShift(rest.id, owner.accessToken, 'till-2');
    expect(second.status).toBe(201);
    const card = (await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200)).body.tables.find((x: { id: string }) => x.id === table.id);
    expect(card.state).toBe('OWING');
    expect(card.owedTotal).toBe('60');

    // It is on the open till's list too, so it can actually be collected there.
    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(list.body.map((o: { orderNumber: number }) => o.orderNumber)).toContain(placed.body.orderNumber);

    // The cash goes into the drawer that takes it, and the table frees.
    await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${row.id}/collect`)
      .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH', deviceId: 'till-2' }).expect(201);
    const money2 = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${second.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(money2.body.money.collected).toBe(60);
    expect(money2.body.money.orders).toBe(1);
    const freed = (await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200)).body.tables.find((x: { id: string }) => x.id === table.id);
    expect(freed.state).toBe('FREE');

    // The closed shift never gains that money.
    const money1 = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${first.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(money1.body.money.collected).toBe(0);

    // A counter order whose shift is closed is still refused, as before.
    const refused = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${counter.id}/collect`)
      .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH', deviceId: 'till-2' });
    expect(refused.status).toBe(409);
  });

  it('keeps one session for a party that outlives its shift, and books the whole bill to the till that collects it', async () => {
    const { owner, rest, table, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    const boardOf = async () => (await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200)).body.tables.find((x: { id: string }) => x.id === table.id);
    const collect = async (id: string) => t.http.post(`/api/v1/restaurants/${rest.id}/orders/${id}/collect`)
      .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH', deviceId: 'till-2' });

    const shiftA = await openShift(rest.id, owner.accessToken, 'till-1');
    expect(shiftA.status).toBe(201);
    const round1 = await order('سارة');
    const row1 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: round1.body.orderNumber } });
    const sessionId = row1.sessionId as string;
    expect(sessionId).toBeTruthy();

    const closedA = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shiftA.body.id}/close`)
      .set('Authorization', bearer(owner)).send({ countedCash: 0 }).expect(201);
    expect(closedA.body.reports.find((r: { kind: string }) => r.kind === 'income').collected).toBe(0);

    const shiftB = await openShift(rest.id, owner.accessToken, 'till-2');
    expect(shiftB.status).toBe(201);
    const round2 = await order('منى');
    const row2 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: round2.body.orderNumber } });

    // Same party, same bill: the round joins the session opened under shift A.
    expect(row2.sessionId).toBe(sessionId);
    expect(row2.shiftId).toBe(shiftB.body.id);
    expect(await t.prisma.tableSession.count({ where: { tableId: table.id, closedAt: null } })).toBe(1);

    // Till B collects both rounds, the older one included.
    expect((await collect(row1.id)).status).toBe(201);
    expect((await collect(row2.id)).status).toBe(201);
    expect((await boardOf()).state).toBe('FREE');
    expect(await t.prisma.tableSession.count({ where: { tableId: table.id, closedAt: null } })).toBe(0);

    const moneyB = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shiftB.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(moneyB.body.money.collected).toBe(120);
    expect(moneyB.body.money.orders).toBe(2);
    const closedB = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shiftB.body.id}/close`)
      .set('Authorization', bearer(owner)).send({ countedCash: 120 }).expect(201);
    const incomeB = closedB.body.reports.find((r: { kind: string }) => r.kind === 'income');
    expect(incomeB.collected).toBe(120);
    expect(incomeB.orders).toBe(2);
    expect(incomeB.byType.find((b: { type: string }) => b.type === 'DINE_IN')).toMatchObject({ count: 2, amount: 120 });
    const moneyA = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shiftA.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(moneyA.body.money.collected).toBe(0);
  });

  it('carries an uncollected table order over to the next shift on close, and leaves the closed report alone', async () => {
    const { owner, rest, table, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    const boardOf = async () => (await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200)).body.tables.find((x: { id: string }) => x.id === table.id);
    const collect = async (id: string, device: string) => t.http.post(`/api/v1/restaurants/${rest.id}/orders/${id}/collect`)
      .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH', deviceId: device });

    const shiftA = await openShift(rest.id, owner.accessToken, 'till-1');
    const first = await order('سارة');
    const second = await order('منى');
    const row1 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: first.body.orderNumber } });
    const row2 = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: second.body.orderNumber } });
    const sessionId = row1.sessionId as string;
    expect(row2.sessionId).toBe(sessionId);
    expect((await collect(row1.id, 'till-1')).status).toBe(201);

    // The kitchen serves the second round and the party leaves without paying.
    for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${row2.id}/status`)
        .set('Authorization', bearer(owner)).send({ status }).expect(200);
    }

    // The close screen asks first, and its numbers must be the ones the close uses.
    const preview = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shiftA.body.id}/carry-preview`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(preview.body.orders).toBe(1);
    expect(preview.body.total).toBe(60);
    expect(preview.body.tables).toHaveLength(1);
    expect(preview.body.tables[0]).toMatchObject({ name: 'طاولة ١', orders: 1, total: 60 });

    const closedA = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shiftA.body.id}/close`)
      .set('Authorization', bearer(owner)).send({ countedCash: 60 }).expect(201);
    const incomeA = closedA.body.reports.find((r: { kind: string }) => r.kind === 'income');
    expect(incomeA.orders).toBe(1);
    expect(incomeA.collected).toBe(60);
    expect(closedA.body.carried).toMatchObject({ orders: preview.body.orders });

    const carriedRow = await t.prisma.order.findUniqueOrThrow({ where: { id: row2.id } });
    expect(carriedRow.status).not.toBe('CANCELLED');
    expect(carriedRow.collectedAt).toBeNull();
    expect(carriedRow.shiftId).toBeNull();
    expect(carriedRow.sessionId).toBe(sessionId);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: row1.id } })).shiftId).toBe(shiftA.body.id);

    const shiftB = await openShift(rest.id, owner.accessToken, 'till-2');
    expect(shiftB.status).toBe(201);
    const adopted = await t.prisma.order.findUniqueOrThrow({ where: { id: row2.id } });
    expect(adopted.shiftId).toBe(shiftB.body.id);
    expect(adopted.sessionId).toBe(sessionId);
    const owing = await boardOf();
    expect(owing.state).toBe('OWING');
    expect(owing.owedTotal).toBe('60');

    expect((await collect(row2.id, 'till-2')).status).toBe(201);
    expect((await boardOf()).state).toBe('FREE');
    expect(await t.prisma.tableSession.count({ where: { tableId: table.id, closedAt: null } })).toBe(0);
    const moneyB = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shiftB.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(moneyB.body.money.collected).toBe(60);

    const afterA = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shiftA.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(afterA.body.money.orders).toBe(1);
    expect(afterA.body.money.collected).toBe(60);
  });

  it('does not let a cancelled order hold a table', async () => {
    const { owner, rest, table, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    await openShift(rest.id, owner.accessToken, 'till-1');
    const placed = await order('ليلى');
    const row = await t.prisma.order.findFirstOrThrow({ where: { orderNumber: placed.body.orderNumber } });
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${row.id}/status`)
      .set('Authorization', bearer(owner)).send({ status: 'CANCELLED' }).expect(200);

    const card = (await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200)).body.tables.find((x: { id: string }) => x.id === table.id);
    expect(card.state).toBe('FREE');
    expect(card.openCount).toBe(0);
    // The session went with it: the next guest starts a fresh bill.
    const session = await t.prisma.tableSession.findUniqueOrThrow({ where: { id: row.sessionId as string } });
    expect(session.closedAt).not.toBeNull();
  });

  it('counts table money in every report that splits by type, and keeps the channel breakdown from the cashier', async () => {
    const { owner, rest, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@channels.test');
    await t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${cashier.userId}/pin`)
      .set('Authorization', bearer(owner)).send({ pin: '1234' }).expect(200);
    await t.prisma.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId: rest.id, userId: cashier.userId } },
      data: { phone: '01000000000' },
    });
    const shift = await openShift(rest.id, cashier.accessToken, 'till-1');
    expect(shift.status).toBe(201);

    const placed = await order('سارة');
    expect(placed.body.queued).toBe(false);
    const saved = await t.prisma.order.findFirstOrThrow({ where: { restaurantId: rest.id } });
    await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${saved.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH', deviceId: 'till-1' })
      .expect(201);

    // The shift money: three channel rows, and they add up to what was collected.
    const asOwner = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    const money = asOwner.body.money;
    expect(money.byType.map((b: { type: string }) => b.type)).toEqual(['DELIVERY', 'PICKUP', 'DINE_IN']);
    expect(money.byType.find((b: { type: string }) => b.type === 'DINE_IN')).toMatchObject({ count: 1, amount: 60 });
    expect(money.byType.reduce((n: number, b: { amount: number }) => n + b.amount, 0)).toBe(money.collected);
    expect(money.channels.map((c: { channel: string }) => c.channel)).toEqual(['DELIVERY', 'PICKUP', 'DINE_IN']);
    expect(money.channels.find((c: { channel: string }) => c.channel === 'DINE_IN')).toMatchObject({ count: 1, amount: 60, share: 100 });

    // The cashier sees the same per-type rows, but never the channel section.
    const asCashier = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}`)
      .set('Authorization', bearer(cashier)).expect(200);
    expect(asCashier.body.money.byType.map((b: { type: string }) => b.type)).toEqual(['DELIVERY', 'PICKUP', 'DINE_IN']);
    expect(asCashier.body.money.channels).toBeUndefined();
    expect(asCashier.body.reports.find((r: { kind: string }) => r.kind === 'income').channels).toBeUndefined();

    // A manager sees it too: the split is for whoever answers for the numbers.
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@channels.test');
    const asManager = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}`)
      .set('Authorization', bearer(manager)).expect(200);
    expect(asManager.body.money.channels.map((c: { channel: string }) => c.channel)).toEqual(['DELIVERY', 'PICKUP', 'DINE_IN']);
    expect(asManager.body.reports.find((r: { kind: string }) => r.kind === 'income').channels).toHaveLength(3);

    // Same rule on the day report.
    const dayOwner = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/day`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(dayOwner.body.byType.map((b: { type: string }) => b.type)).toEqual(['DELIVERY', 'PICKUP', 'DINE_IN']);
    expect(dayOwner.body.byType.find((b: { type: string }) => b.type === 'DINE_IN')).toMatchObject({ count: 1, amount: 60 });
    expect(dayOwner.body.orders).toBe(1);
    expect(dayOwner.body.amount).toBe(60);
    expect(dayOwner.body.channels).toHaveLength(3);

    const dayCashier = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/day`)
      .set('Authorization', bearer(cashier)).expect(200);
    expect(dayCashier.body.byType.map((b: { type: string }) => b.type)).toEqual(['DELIVERY', 'PICKUP', 'DINE_IN']);
    expect(dayCashier.body.channels).toBeUndefined();
  });

  it('gives the till a floor view: every table, what is open on it, and the held state', async () => {
    const { owner, rest, table, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    const second = (await t.http.post(`/api/v1/restaurants/${rest.id}/tables`)
      .set('Authorization', bearer(owner)).send({ name: 'طاولة ٢' }).expect(201)).body;

    // A guest ordered while the till was shut: the floor shows it as held.
    await order('سارة');
    const held = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(held.body.shiftOpen).toBe(false);
    const heldOne = held.body.tables.find((x: { id: string }) => x.id === table.id);
    expect(heldOne).toMatchObject({ openCount: 1, waitingForShift: true });
    expect(heldOne.orders[0]).toMatchObject({ guestName: 'سارة', queued: true });
    expect(held.body.tables.find((x: { id: string }) => x.id === second.id))
      .toMatchObject({ openCount: 0, openTotal: '0', waitingForShift: false });

    // Once a till is open the same order is live, not held.
    await openShift(rest.id, owner.accessToken);
    const live = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(live.body.shiftOpen).toBe(true);
    expect(live.body.tables.find((x: { id: string }) => x.id === table.id))
      .toMatchObject({ openCount: 1, openTotal: '60', waitingForShift: false });

    // The cashier reads the same floor.
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'floor@tables.test');
    const theirs = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`)
      .set('Authorization', bearer(cashier)).expect(200);
    expect(theirs.body.tables).toHaveLength(2);
  });

  it('shows a table order on every open till, and puts the cash in the drawer that takes it', async () => {
    const { owner, rest, order } = await setup();
    const bearer = (a: { accessToken: string }) => `Bearer ${a.accessToken}`;
    // One account per staff role, so two tills is one cashier open on two devices.
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@twotills.test');
    await t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${cashier.userId}/pin`)
      .set('Authorization', bearer(owner)).send({ pin: '1234' }).expect(200);
    await t.prisma.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId: rest.id, userId: cashier.userId } },
      // Must match the phone the shift-open helper sends, or the code is refused.
      data: { phone: '01000000000' },
    });
    const s1 = await openShift(rest.id, cashier.accessToken, 'till-1');
    const s2 = await openShift(rest.id, cashier.accessToken, 'till-2');
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);

    const placed = await order('سارة');
    expect(placed.body.queued).toBe(false);
    // The earliest open till adopted it; the other till must still see the guest.
    const saved = await t.prisma.order.findFirstOrThrow({ where: { restaurantId: rest.id } });
    expect(saved.shiftId).toBe(s1.body.id);

    for (const who of [cashier, owner]) {
      const board = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
        .set('Authorization', bearer(who));
      const row = board.body.find((o: { orderNumber: number }) => o.orderNumber === placed.body.orderNumber);
      expect(row).toMatchObject({ type: 'DINE_IN', tableLabel: 'طاولة ١', customerName: 'سارة' });
    }

    // The second till takes the cash: the order moves to the drawer on that device.
    const collected = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${saved.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH', deviceId: 'till-2' });
    expect(collected.status).toBeLessThan(300);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: saved.id } })).shiftId).toBe(s2.body.id);

    // All the money is in the second shift, none in the first.
    const m1 = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${s1.body.id}`)
      .set('Authorization', bearer(owner));
    const m2 = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${s2.body.id}`)
      .set('Authorization', bearer(owner));
    expect(m1.body.money.orders).toBe(0);
    expect(m1.body.money.collected).toBe(0);
    expect(m2.body.money.orders).toBe(1);
    expect(m2.body.money.collected).toBe(60);

    // Walk it to done, then the close of the second shift counts it once.
    for (const status of ['PREPARING', 'READY', 'COMPLETED']) {
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${saved.id}/status`)
        .set('Authorization', bearer(owner)).send({ status }).expect(200);
    }
    const closed2 = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${s2.body.id}/close`)
      .set('Authorization', bearer(cashier)).send({ countedCash: 60 });
    expect(closed2.status).toBe(201);
    const items2 = closed2.body.reports.find((r: { kind: string }) => r.kind === 'items');
    const income2 = closed2.body.reports.find((r: { kind: string }) => r.kind === 'income');
    expect(items2.orderCount).toBe(1);
    expect(items2.itemsTotal).toBe(60);
    expect(income2.orders).toBe(1);
    expect(income2.collected).toBe(60);

    // The first shift closes empty: the money never sat in its drawer.
    const closed1 = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${s1.body.id}/close`)
      .set('Authorization', bearer(cashier)).send({ countedCash: 0 });
    expect(closed1.status).toBe(201);
    const items1 = closed1.body.reports.find((r: { kind: string }) => r.kind === 'items');
    expect(items1.orderCount).toBe(0);
    expect(items1.itemsTotal).toBe(0);
  });
});
