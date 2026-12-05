import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * Correcting how the money came in. Allowed only while the shift that owns the
 * order is still open, because a closed shift's cash and per-method totals are
 * final. Every correction is written to the order's edit log with its actor.
 */
describe('Collection-method correction (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@corr.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Correction Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@corr.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@corr.com');
    await t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${cashier.userId}/pin`)
      .set('Authorization', bearer(owner)).send({ pin: '1234' }).expect(200);
    await t.prisma.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId: rest.id, userId: cashier.userId } },
      data: { phone: '01111111111' },
    });
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', bearer(owner)).send({ name: 'Main' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', bearer(owner)).send({ name: 'مشروبات' }).expect(201)).body;
    const product = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', bearer(owner)).send({ name: 'قهوة', basePrice: 45 }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`)
      .set('Authorization', bearer(owner)).expect(201);
    await t.http.put(`/api/v1/restaurants/${rest.id}/order-edit-password`)
      .set('Authorization', bearer(manager)).send({ password: 'edits-2026' }).expect(200);
    const openShift = async () => (await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`)
      .set('Authorization', bearer(cashier))
      .send({ deviceId: 'till-a', name: 'Ali', phone: '01111111111', pin: '1234', openingCash: 0 })
      .expect(201)).body;
    const createOrder = async () => (await t.http.post(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', bearer(cashier))
      .send({ deviceId: 'till-a', items: [{ productId: product.id, quantity: 1 }], type: 'PICKUP', customerName: 'Corr', customerPhone: '01055550000' })
      .expect(201)).body;
    const collect = (id: string, method: string) => t.http.post(`/api/v1/restaurants/${rest.id}/orders/${id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: method });
    const edit = (id: string, body: Record<string, unknown>) => t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${id}`)
      .set('Authorization', bearer(cashier)).send({ editPassword: 'edits-2026', ...body });
    return { owner, rest, cashier, manager, openShift, createOrder, collect, edit };
  }

  it('1. CARD to CASH moves the shift cash and its by-method breakdown, and is logged', async () => {
    const { owner, rest, manager, openShift, createOrder, collect, edit } = await setup();
    const shift = await openShift();
    const o = await createOrder();
    await collect(o.id, 'CARD').expect(201);
    const before = (await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shift.id}`)
      .set('Authorization', bearer(manager)).expect(200)).body;
    expect(before.money.byMethod.map((m: { method: string }) => m.method)).toEqual(['CARD']);

    const fixed = await edit(o.id, { collectedMethod: 'CASH' }).expect(200);
    expect(fixed.body.collectedMethod).toBe('CASH');

    const after = (await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shift.id}`)
      .set('Authorization', bearer(manager)).expect(200)).body;
    expect(after.money.byMethod).toEqual([{ method: 'CASH', count: 1, amount: 45 }]);
    expect(after.money.collected).toBe(45);
    // the edit log carries the change with its actor
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { editLogs: true } });
    const log = row.editLogs.at(-1)!;
    expect(log.actorUserId).toBeTruthy();
    expect((log.changes as { field: string; from: string; to: string }[]))
      .toContainEqual({ field: 'collectedMethod', from: 'CARD', to: 'CASH' });
    void owner;
  });

  it('2. a closed shift refuses the correction with its own code', async () => {
    const { rest, cashier, openShift, createOrder, collect, edit } = await setup();
    const shift = await openShift();
    const o = await createOrder();
    await collect(o.id, 'CARD').expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift.id}/close`)
      .set('Authorization', bearer(cashier)).send({ countedCash: 0 }).expect(201);
    const refused = await edit(o.id, { collectedMethod: 'CASH' }).expect(409);
    expect(refused.body.code).toBe('ORDER_SHIFT_CLOSED');
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).collectedMethod).toBe('CARD');
  });

  it('3. an order with no shift can be corrected, and a paid-online order has no collection to correct', async () => {
    const { owner, rest, edit } = await setup();
    const loose = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 900, type: 'DELIVERY', status: 'CONFIRMED',
        customerName: 'No shift', customerPhone: '01099887766', subtotal: 45, total: 45, currency: 'EGP',
        paymentMethod: 'CASH', collectedMethod: 'CARD', collectedAt: new Date(), collectedByUserId: null,
      } as never,
    });
    const ok = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${loose.id}`)
      .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH' }).expect(200);
    expect(ok.body.collectedMethod).toBe('CASH');
    const online = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 901, type: 'DELIVERY', status: 'CONFIRMED',
        customerName: 'Online', customerPhone: '01099887766', subtotal: 45, total: 45, currency: 'EGP',
        paymentMethod: 'ONLINE', paymentStatus: 'PAID',
      } as never,
    });
    const refused = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${online.id}`)
      .set('Authorization', bearer(owner)).send({ collectedMethod: 'CASH' }).expect(400);
    expect(refused.body.code).toBe('COLLECTED_METHOD_NOT_ALLOWED');
    void edit;
  });
});
