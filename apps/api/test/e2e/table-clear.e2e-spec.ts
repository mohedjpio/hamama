import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * Clearing a table: the party has left, so the cashier closes its session. Money
 * comes first - a table that still owes anything is refused with the amount - and
 * clearing never reopens or removes a table and never touches a collection.
 */
describe('Clearing a table (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@clear.test', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Clear Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const menu = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } });
    const cat = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' } });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'كشري', basePrice: 60 },
    });
    await t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${owner.userId}/pin`)
      .set('Authorization', bearer(owner)).send({ pin: '1234' });
    const table = (await t.http.post(`/api/v1/restaurants/${rest.id}/tables`)
      .set('Authorization', bearer(owner)).send({ name: 'طاولة ٤', capacity: 4 })).body;
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cashier@clear.test');
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kitchen@clear.test');
    const shift = (await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`)
      .set('Authorization', bearer(owner))
      .send({ deviceId: 'till-1', name: 'Owner', phone: '01000000000', pin: '1234', openingCash: 0 })).body;
    const order = async (guestName = 'أحمد') => t.http
      .post(`/api/v1/public/tables/${table.token}/orders`)
      .send({ guestName, items: [{ productId: product.id, quantity: 1 }] });
    const clear = (who: { accessToken: string }) => t.http
      .post(`/api/v1/restaurants/${rest.id}/tables/${table.id}/clear`)
      .set('Authorization', bearer(who));
    return { owner, rest, table, cashier, kitchen, shift, order, clear };
  }

  it('is a no-op on a free table, and the table stays exactly as it was', async () => {
    const { owner, rest, table, clear } = await setup();
    const res = await clear(owner);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ cleared: false, reason: 'FREE', tableId: table.id });

    const tables = await t.http.get(`/api/v1/restaurants/${rest.id}/tables`).set('Authorization', bearer(owner));
    expect(tables.body.map((x: { id: string }) => x.id)).toContain(table.id);
    const sessions = await t.prisma.tableSession.count({ where: { tableId: table.id } });
    expect(sessions).toBe(0);
  });

  it('refuses a table that still owes money, and says how much', async () => {
    const { rest, table, cashier, order, clear } = await setup();
    expect((await order()).status).toBe(201);

    const res = await clear(cashier);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TABLE_OWES_MONEY');
    expect(res.body.details).toMatchObject({ amount: '60', currency: 'EGP' });

    // still sitting: the session is open and the order is untouched
    const session = await t.prisma.tableSession.findFirstOrThrow({ where: { tableId: table.id } });
    expect(session.closedAt).toBeNull();
    const orders = await t.prisma.order.findMany({ where: { restaurantId: rest.id } });
    expect(orders).toHaveLength(1);
    expect(orders[0].collectedAt).toBeNull();
  });

  it('closes a settled table, records who cleared it, and shows it in the shift log', async () => {
    const { owner, rest, table, cashier, order, clear } = await setup();
    const placed = await order();
    expect(placed.status).toBe(201);
    // the guest paid online, so the money is in and no till is involved: the
    // session is still open, which is the table the floor has to take back
    const saved = await t.prisma.order.findFirstOrThrow({ where: { restaurantId: rest.id } });
    await t.prisma.order.update({
      where: { id: saved.id },
      data: { paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: new Date() },
    });
    expect((await t.prisma.tableSession.findFirstOrThrow({ where: { tableId: table.id } })).closedAt).toBeNull();

    const res = await clear(cashier);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ cleared: true, tableId: table.id, clearedBy: { name: 'CASHIER' } });
    expect(res.body.closedAt).toBeTruthy();

    const session = await t.prisma.tableSession.findFirstOrThrow({ where: { tableId: table.id } });
    expect(session.closedAt).not.toBeNull();
    expect(session.closeReason).toBe('CLEARED');
    expect(session.closedByUserId).toBe(cashier.userId);

    // the money is where it was: clearing moved no cash
    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: saved.id } });
    expect(after.paymentStatus).toBe('PAID');
    expect(after.collectedAt).toBeNull();
    expect(String(after.total)).toBe('60');

    // the shift log names the table, the time and the person
    const shift = await t.prisma.shift.findFirstOrThrow({ where: { restaurantId: rest.id } });
    // the shift belongs to the owner who opened it, so he reads it
    const log = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shift.id}`)
      .set('Authorization', bearer(owner));
    expect(log.status).toBe(200);
    expect(log.body.clearedTables).toEqual([
      expect.objectContaining({ tableId: table.id, tableName: 'طاولة ٤', byName: 'CASHIER' }),
    ]);

    // and the table is free again on the floor
    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/board`).set('Authorization', bearer(cashier));
    expect(board.body.tables.find((x: { id: string }) => x.id === table.id).state).toBe('FREE');
  });

  it('is the cashier\'s move and up: the kitchen is refused and nothing changes', async () => {
    const { table, kitchen, order, clear } = await setup();
    expect((await order()).status).toBe(201);
    const res = await clear(kitchen);
    expect(res.status).toBe(403);
    const session = await t.prisma.tableSession.findFirstOrThrow({ where: { tableId: table.id } });
    expect(session.closedAt).toBeNull();
  });
});
