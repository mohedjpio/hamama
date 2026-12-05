import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The append-only status trail behind the courier timings. Real Postgres, real
 * HTTP: staff walk the order through the kitchen, the courier finishes it, and
 * the trail records every move with who made it, in order, and never rewrites
 * an earlier row.
 */
describe('Order status log (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Trail Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const courier = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
    return { owner, rest, cashier, courier };
  }

  it('records every status change with its actor, in order, and keeps earlier rows untouched', async () => {
    const { owner, rest, cashier, courier } = await setup();
    const order = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 1, type: 'DELIVERY', status: 'NEW', customerName: 'Mona Adel',
        customerPhone: '01099887766', customerAddress: '12 Nasr St', subtotal: 100, total: 100, currency: 'EGP',
      } as never,
    });
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/courier-assignment`)
      .set('Authorization', bearer(owner)).send({ courierUserId: courier.userId }).expect(200);

    const staff = (status: string) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/status`).set('Authorization', bearer(cashier)).send({ status });
    for (const s of ['CONFIRMED', 'PREPARING', 'READY']) await staff(s).expect(200);
    const afterKitchen = await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${order.id}`)
      .set('Authorization', bearer(cashier)).expect(200);
    expect(afterKitchen.body.statusLogs.map((r: { status: string }) => r.status)).toEqual(['CONFIRMED', 'PREPARING', 'READY']);
    const kept = afterKitchen.body.statusLogs.map((r: { id: string; at: string }) => ({ id: r.id, at: r.at }));

    // the courier finishes it: his moves are logged with him as the actor
    const courierMove = (status: string, extra: Record<string, unknown> = {}) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/courier/orders/${order.id}/status`).set('Authorization', bearer(courier)).send({ status, ...extra });
    await courierMove('OUT_FOR_DELIVERY').expect(200);
    // a cash delivery carries the collected method (stage 4 rule)
    await courierMove('COMPLETED', { collectedMethod: 'CASH' }).expect(200);

    const done = await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${order.id}`)
      .set('Authorization', bearer(cashier)).expect(200);
    const trail = done.body.statusLogs as { status: string; actorUserId: string | null; at: string }[];
    expect(trail.map((r) => r.status)).toEqual(['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED']);
    expect(trail.slice(0, 3).every((r) => r.actorUserId === cashier.userId)).toBe(true);
    expect(trail.slice(3).every((r) => r.actorUserId === courier.userId)).toBe(true);
    // append-only: the rows written before the courier moved are byte-for-byte the same
    expect(trail.slice(0, 3).map((r) => ({ id: (r as unknown as { id: string }).id, at: r.at }))).toEqual(kept);
    // and the timestamps move forward
    const times = trail.map((r) => Date.parse(r.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));

    // the courier's own board does not carry the trail at all
    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders`).set('Authorization', bearer(courier)).expect(200);
    expect(JSON.stringify(board.body)).not.toContain('statusLogs');
  });

  it('leaves an order created before the log existed with no rows, so its timings read as not measured', async () => {
    const { rest, cashier } = await setup();
    const old = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 2, type: 'DELIVERY', status: 'COMPLETED', customerName: 'Ali',
        customerPhone: '01099887700', customerAddress: '3 Nile St', subtotal: 50, total: 50, currency: 'EGP',
      } as never,
    });
    const detail = await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${old.id}`)
      .set('Authorization', bearer(cashier)).expect(200);
    expect(detail.body.statusLogs).toEqual([]);
  });

  it('logs a cancel made by another staff member after assignment, and the courier can no longer move it', async () => {
    const { owner, rest, cashier, courier } = await setup();
    const order = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 3, type: 'DELIVERY', status: 'READY', customerName: 'Nour',
        customerPhone: '01099887711', customerAddress: '7 Palm St', subtotal: 80, total: 80, currency: 'EGP',
      } as never,
    });
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/courier-assignment`)
      .set('Authorization', bearer(owner)).send({ courierUserId: courier.userId }).expect(200);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/status`)
      .set('Authorization', bearer(owner)).send({ status: 'CANCELLED' }).expect(200);
    const rows = await t.prisma.orderStatusLog.findMany({ where: { orderId: order.id }, orderBy: { at: 'asc' } });
    expect(rows.map((r) => [r.status, r.actorUserId])).toEqual([['CANCELLED', owner.userId]]);
    // the courier sees the cancelled order but can no longer move it
    await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/orders/${order.id}/status`)
      .set('Authorization', bearer(courier)).send({ status: 'OUT_FOR_DELIVERY' }).expect(400);
  });
});
