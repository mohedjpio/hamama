import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The couriers page for one local day: money per courier and method, timings
 * from the append-only trail, delays, and who may look at it.
 */
describe('Courier report (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;
  // The report windows one day in the restaurant's own timezone (UTC+2 unless a
  // test says otherwise), not the machine's, and this suite runs with
  // TZ=Pacific/Kiritimati: noon there is midnight of the restaurant's day, so a
  // fixture anchored to the machine's clock wrote every delivery into the day
  // before. Anchor to midday of the restaurant's local day instead, and ask the
  // report for that same date, so the numbers do not depend on the machine's
  // timezone or on the hour the suite happens to run.
  const RESTAURANT_OFFSET_MIN = 120;
  const localNow = new Date(Date.now() + RESTAURANT_OFFSET_MIN * 60000);
  const localDay = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() - 1, 12));
  const DAY = localDay.toISOString().slice(0, 10);
  const base = localDay.getTime() - RESTAURANT_OFFSET_MIN * 60000;
  const ago = (min: number) => new Date(base - min * 60000);

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Report Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
    const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
    const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
    return { owner, rest, manager, cashier, kitchen, c1, c2 };
  }

  /** An order with a full trail, written the way the app writes it. */
  async function orderWithTrail(
    restaurantId: string,
    n: number,
    courierUserId: string,
    trail: { status: string; min: number }[],
    over: Record<string, unknown> = {},
  ) {
    const order = await t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'DELIVERY', status: trail[trail.length - 1].status,
        customerName: 'Mona', customerPhone: '01099887766', customerAddress: `${n} Nasr St`,
        subtotal: 100, total: 100, currency: 'EGP',
        courierUserId, courierAssignedAt: ago(trail[0].min),
        ...over,
      } as never,
    });
    for (const step of trail) {
      await t.prisma.orderStatusLog.create({ data: { orderId: order.id, status: step.status as never, at: ago(step.min) } });
    }
    return order;
  }

  it('reports deliveries, money by method and timings per courier, and flags a delayed order', async () => {
    const { owner, rest, c1, c2 } = await setup();
    // c1: three deliveries, one of them 90 minutes from READY to delivered
    await orderWithTrail(rest.id, 1, c1.userId, [
      { status: 'READY', min: 295 }, { status: 'OUT_FOR_DELIVERY', min: 290 }, { status: 'COMPLETED', min: 270 },
    ], { total: 100, collectedMethod: 'CASH', collectedByUserId: c1.userId, collectedAt: ago(270), courierAssignedAt: ago(300) });
    await orderWithTrail(rest.id, 2, c1.userId, [
      { status: 'READY', min: 240 }, { status: 'OUT_FOR_DELIVERY', min: 235 }, { status: 'COMPLETED', min: 150 },
    ], { total: 200, collectedMethod: 'INSTAPAY', collectedByUserId: c1.userId, collectedAt: ago(150), courierAssignedAt: ago(240) });
    await orderWithTrail(rest.id, 3, c1.userId, [
      { status: 'READY', min: 100 }, { status: 'OUT_FOR_DELIVERY', min: 95 }, { status: 'COMPLETED', min: 60 },
    ], { total: 400, paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: ago(60), courierAssignedAt: ago(100) });
    // c1: one cancelled after assignment
    await orderWithTrail(rest.id, 4, c1.userId, [
      { status: 'CANCELLED', min: 110 },
    ], { status: 'CANCELLED', courierAssignedAt: ago(120) });
    // c2: one card delivery
    await orderWithTrail(rest.id, 5, c2.userId, [
      { status: 'READY', min: 50 }, { status: 'OUT_FOR_DELIVERY', min: 45 }, { status: 'COMPLETED', min: 20 },
    ], { total: 50, collectedMethod: 'CARD', collectedByUserId: c2.userId, collectedAt: ago(20), courierAssignedAt: ago(50) });

    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary?date=${DAY}`)
      .set('Authorization', bearer(owner)).expect(200);
    const body = res.body;
    expect(body.delayLimitMinutes).toBe(45);
    expect(body.totals.delivered).toBe(4);

    const first = body.couriers.find((c: { userId: string }) => c.userId === c1.userId);
    expect(first.delivered).toBe(3);
    expect(first.collected.total).toBe(300);
    expect(first.collected.methods).toEqual([
      { method: 'INSTAPAY', count: 1, amount: 200 },
      { method: 'CASH', count: 1, amount: 100 },
    ]);
    expect(first.collected.cashToHandIn).toBe(100);
    expect(first.collected.paidOnline).toEqual({ count: 1, amount: 0 });
    expect(first.delayed).toBe(1);
    expect(first.cancelledAfterAssignment).toBe(1);
    // READY -> delivered: 25, 90 and 40 minutes
    expect(first.timings.readyToDelivered).toEqual({ average: 51.7, slowest: 90 });
    // assigned -> pickup: 10, 5 and 5
    expect(first.timings.assignToPickup).toEqual({ average: 6.7, slowest: 10 });
    // on the road: 20, 85 and 35
    expect(first.timings.onTheRoad).toEqual({ average: 46.7, slowest: 85 });
    expect(first.orders.length).toBe(4);
    // 30 + 90 + 40 minutes from assignment to the door
    expect(first.activeMinutes).toBe(160);

    const second = body.couriers.find((c: { userId: string }) => c.userId === c2.userId);
    expect(second.delivered).toBe(1);
    expect(second.collected.methods).toEqual([{ method: 'CARD', count: 1, amount: 50 }]);
    expect(second.collected.cashToHandIn).toBe(0);
    expect(second.delayed).toBe(0);

    // the drill-down lists his own orders with their durations
    const drill = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/${c1.userId}/orders?date=${DAY}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(drill.body.orders.length).toBe(4);
    const delayed = drill.body.orders.find((o: { orderNumber: number }) => o.orderNumber === 2);
    expect(delayed.delayed).toBe(true);
    expect(delayed.readyToDeliveredMin).toBe(90);
    expect(delayed.collectedMethod).toBe('INSTAPAY');
  });

  it('leaves a duration it cannot measure as null instead of inventing one', async () => {
    const { owner, rest, c1 } = await setup();
    // an old order: no trail at all, only the assignment time
    await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 9, type: 'DELIVERY', status: 'COMPLETED', customerName: 'Ali',
        customerPhone: '01099887700', customerAddress: '3 Nile St', subtotal: 50, total: 50, currency: 'EGP',
        courierUserId: c1.userId, courierAssignedAt: ago(30), collectedMethod: 'CASH', collectedAt: ago(10),
      } as never,
    });
    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary?date=${DAY}`)
      .set('Authorization', bearer(owner)).expect(200);
    const row = res.body.couriers.find((c: { userId: string }) => c.userId === c1.userId);
    expect(row.orders[0].readyToDeliveredMin).toBeNull();
    expect(row.orders[0].delayed).toBeNull();
    expect(row.timings.readyToDelivered).toEqual({ average: null, slowest: null });
    expect(row.delivered).toBe(1);
  });

  it('windows the day in the restaurant timezone, not the server clock', async () => {
    const { owner, rest, c1 } = await setup();
    // Two deliveries sit just inside the edges of the restaurant's local day and
    // two just outside it; only the inside pair belongs to the report. A report
    // that windowed on UTC, or on the machine's clock, would pick the wrong pair.
    const nowLocal = new Date(Date.now() + RESTAURANT_OFFSET_MIN * 60000);
    const noon = Date.UTC(nowLocal.getUTCFullYear(), nowLocal.getUTCMonth(), nowLocal.getUTCDate(), 12) - RESTAURANT_OFFSET_MIN * 60000;
    const start = noon - 12 * 60 * 60000;
    const end = noon + 12 * 60 * 60000;
    const at = (ms: number) => new Date(ms);
    const trail = async (n: number, assigned: Date, completed: Date) => {
      const order = await t.prisma.order.create({
        data: {
          restaurantId: rest.id, orderNumber: n, type: 'DELIVERY', status: 'COMPLETED', customerName: 'Mona',
          customerPhone: '01099887766', customerAddress: `${n} Nasr St`, subtotal: 100, total: 100, currency: 'EGP',
          courierUserId: c1.userId, courierAssignedAt: assigned,
        } as never,
      });
      await t.prisma.orderStatusLog.create({ data: { orderId: order.id, status: 'COMPLETED' as never, at: completed } });
    };
    await trail(1, at(start + 5 * 60000), at(start + 20 * 60000)); // the day's first minutes
    await trail(2, at(end - 20 * 60000), at(end - 5 * 60000)); // the day's last minutes
    await trail(3, at(start - 5 * 60000), at(start - 1 * 60000)); // the day before
    await trail(4, at(end + 5 * 60000), at(end + 10 * 60000)); // the day after

    // no date: the page asks for "today", which is today in the restaurant's zone
    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(res.body.date).toBe(nowLocal.toISOString().slice(0, 10));
    const mine = res.body.couriers.find((c: { userId: string }) => c.userId === c1.userId);
    // newest first
    expect(mine.orders.map((o: { orderNumber: number }) => o.orderNumber)).toEqual([2, 1]);
    expect(mine.delivered).toBe(2);
  });

  it('is manager and up only, and the delay limit follows the restaurant setting', async () => {
    const { owner, rest, manager, cashier, kitchen, c1 } = await setup();
    for (const who of [cashier, kitchen, c1]) {
      const res = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary`).set('Authorization', bearer(who));
      expect(res.status).toBe(403);
      const drill = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/${c1.userId}/orders`).set('Authorization', bearer(who));
      expect(drill.status).toBe(403);
    }
    await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary`).set('Authorization', bearer(manager)).expect(200);

    // the owner tightens the delay limit to 10 minutes; the same order is now delayed
    await orderWithTrail(rest.id, 1, c1.userId, [
      { status: 'READY', min: 40 }, { status: 'OUT_FOR_DELIVERY', min: 38 }, { status: 'COMPLETED', min: 20 },
    ], { total: 10, collectedMethod: 'CASH', collectedAt: ago(20), courierAssignedAt: ago(40) });
    await t.prisma.restaurant.update({ where: { id: rest.id }, data: { courierDelayMinutes: 10 } });
    const tight = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary?date=${DAY}`).set('Authorization', bearer(owner)).expect(200);
    expect(tight.body.delayLimitMinutes).toBe(10);
    expect(tight.body.couriers.find((c: { userId: string }) => c.userId === c1.userId).delayed).toBe(1);

    // a bad date and a non-courier drill-down are refused
    await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary?date=12-06-2026`).set('Authorization', bearer(owner)).expect(400);
    await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/${cashier.userId}/orders`).set('Authorization', bearer(owner)).expect(400);
  });

  it('lets a manager change the delay limit through the restaurant form, and refuses it to staff below', async () => {
    const { owner, rest, manager, cashier, kitchen } = await setup();
    // what the settings form sends
    const saved = await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(manager)).send({ courierDelayMinutes: 30 }).expect(200);
    expect(saved.body.courierDelayMinutes).toBe(30);
    const reread = await t.http.get(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner)).expect(200);
    expect(reread.body.courierDelayMinutes).toBe(30);

    // it drives the report limit
    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary`).set('Authorization', bearer(owner)).expect(200);
    expect(res.body.delayLimitMinutes).toBe(30);

    // out-of-range values are rejected instead of saved
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner)).send({ courierDelayMinutes: 0 }).expect(400);
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner)).send({ courierDelayMinutes: 241 }).expect(400);
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner)).send({ courierDelayMinutes: 12.5 }).expect(400);

    // cashier and kitchen cannot reach the restaurant update at all
    for (const who of [cashier, kitchen]) {
      const r = await t.http.patch(`/api/v1/restaurants/${rest.id}`)
        .set('Authorization', bearer(who)).send({ courierDelayMinutes: 5 });
      expect(r.status).toBe(403);
    }
    const still = await t.http.get(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner)).expect(200);
    expect(still.body.courierDelayMinutes).toBe(30);
  });
});
