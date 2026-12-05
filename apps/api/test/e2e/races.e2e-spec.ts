import { createHmac } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * Races that used to be read-then-write windows. Each test drives the two
 * requests concurrently and then asserts the invariant that must hold whatever
 * the interleaving was: one settle, one close, one courier, a total that matches
 * its items, and a paid order that stays paid.
 */
describe('Concurrent writes (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@race.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Race Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@race.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@race.com');
    const courierA = await addStaff(t, rest.id, 'COURIER', 'c1@race.com');
    const courierB = await addStaff(t, rest.id, 'COURIER', 'c2@race.com');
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
    const order = async (over: Record<string, unknown> = {}) =>
      (await t.http.post(`/api/v1/restaurants/${rest.id}/orders`)
        .set('Authorization', bearer(cashier))
        .send({
          items: [{ productId: product.id, quantity: 1 }], type: 'PICKUP',
          customerName: 'Race', customerPhone: '01055550000', ...over,
        }).expect(201)).body;
    const orderUrl = (id: string) => `/api/v1/restaurants/${rest.id}/orders/${id}`;
    return { owner, rest, cashier, manager, courierA, courierB, product, order, orderUrl };
  }

  it('1. two concurrent edits never leave a total that disagrees with its items', async () => {
    const { owner, rest, order, orderUrl } = await setup();
    for (let i = 0; i < 4; i++) {
      const o = await order({ customerName: `race-${i}` });
      const [items, name] = await Promise.all([
        t.http.patch(orderUrl(o.id)).set('Authorization', bearer(owner))
          .send({ items: [{ orderItemId: o.items[0].id, quantity: 3 }] }),
        t.http.patch(orderUrl(o.id)).set('Authorization', bearer(owner))
          .send({ customerName: `name-${i}` }),
      ]);
      expect([items.status, name.status].filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
      const after = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { items: true } });
      const qty = after.items.reduce((s, it) => s + it.quantity, 0);
      expect({ order: after.orderNumber, qty, total: Number(after.total) })
        .toEqual({ order: after.orderNumber, qty, total: qty * 45 });
      // Every edit that landed moved the version by exactly one, and any edit
      // that lost said so instead of writing a total from its stale read.
      const landed = [items, name].filter((r) => r.status === 200).length;
      expect(after.version).toBe(landed);
      for (const r of [items, name]) {
        if (r.status === 200) continue;
        expect(r.status).toBe(409);
        expect(r.body.code).toBe('ORDER_CHANGED');
      }
    }
    void rest;
  });

  it('2. two cashiers collecting at once: one settle, one receipt', async () => {
    const { cashier, order, orderUrl } = await setup();
    const o = await order();
    const collect = () => t.http.post(`${orderUrl(o.id)}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH' });
    const [a, b] = await Promise.all([collect(), collect()]);
    const settled = [a, b].filter((r) => r.status === 201);
    expect(settled).toHaveLength(1);
    expect([a, b].filter((r) => r.status === 409).length).toBe(1);
    const logs = await t.prisma.orderStatusLog.count({ where: { orderId: o.id, status: 'COMPLETED' } });
    expect(logs).toBe(1);
  });

  it('3. a stale FAILED webhook never un-pays a paid order', async () => {
    const { rest, order } = await setup();
    const o = await order();
    const secret = process.env.PAYMOB_HMAC_SECRET ?? 'test-paymob-hmac-secret';
    const obj = (id: number, success: boolean) => ({
      amount_cents: Math.round(Number(o.total) * 100), created_at: '2026-12-04T15:00:00.000000',
      currency: o.currency, error_occured: !success, has_parent_transaction: false, id,
      integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false,
      is_standalone_payment: true, is_voided: false, order: 777, owner: 555, pending: false,
      source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
      success, special_reference: `order:${o.id}`,
    });
    const sign = (x: Record<string, unknown>) => {
      const src = x.source_data as Record<string, unknown>;
      const fields = [
        x.amount_cents, x.created_at, x.currency, x.error_occured, x.has_parent_transaction, x.id,
        x.integration_id, x.is_3d_secure, x.is_auth, x.is_capture, x.is_refunded, x.is_standalone_payment,
        x.is_voided, x.order, x.owner, x.pending, src.pan, src.sub_type, src.type, x.success,
      ];
      return createHmac('sha512', secret).update(fields.map((f) => String(f ?? '')).join('')).digest('hex');
    };
    const hook = (x: Record<string, unknown>) =>
      t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${sign(x)}`).send({ obj: x });
    await hook(obj(991001, true)).expect(200);
    const paid = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(paid.paymentStatus).toBe('PAID');
    // A late FAILED for an older transaction arrives after the money landed.
    await hook(obj(991000, false)).expect(200);
    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.paymentStatus).toBe('PAID');
    expect(after.paidAt).not.toBeNull();
    void rest;
  });

  it('4. two closes of the same shift: one closes, one is refused', async () => {
    const { rest, cashier } = await setup();
    const opened = (await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`)
      .set('Authorization', bearer(cashier))
      .send({ deviceId: 'till-a', name: 'Ali', phone: '01111111111', pin: '1234', openingCash: 100 })
      .expect(201)).body;
    const close = (countedCash: number) => t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${opened.id}/close`)
      .set('Authorization', bearer(cashier)).send({ countedCash });
    const [a, b] = await Promise.all([close(100), close(999)]);
    expect([a, b].filter((r) => r.status === 201)).toHaveLength(1);
    expect([a, b].filter((r) => r.status === 409)).toHaveLength(1);
    const row = await t.prisma.shift.findUniqueOrThrow({ where: { id: opened.id } });
    expect(row.status).toBe('CLOSED');
    expect([100, 999]).toContain(Number(row.countedCash));
  });

  it('5. two couriers accepting at once: one wins, the other is told', async () => {
    const { owner, rest, courierA, courierB, order } = await setup();
    const o = await order({ type: 'DELIVERY', customerAddress: '1 Race Street' });
    const assign = (userId: string) => t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${o.id}/courier-assignment`)
      .set('Authorization', bearer(owner)).send({ courierUserId: userId });
    const [a, b] = await Promise.all([assign(courierA.userId), assign(courierB.userId)]);
    expect([a, b].filter((r) => r.status === 200)).toHaveLength(1);
    expect([a, b].filter((r) => r.status === 409)).toHaveLength(1);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    const winners = [courierA.userId, courierB.userId];
    expect(winners).toContain(row.courierUserId);
    // and the winner is the one whose request said 200
    const okIndex = [a, b].findIndex((r) => r.status === 200);
    expect(row.courierUserId).toBe(winners[okIndex]);
  });

  it('6. a duplicate webhook delivered twice at once is a clean duplicate, not a 500', async () => {
    const { order } = await setup();
    const o = await order();
    const secret = process.env.PAYMOB_HMAC_SECRET ?? 'test-paymob-hmac-secret';
    const obj = {
      amount_cents: Math.round(Number(o.total) * 100), created_at: '2026-12-04T15:00:00.000000',
      currency: o.currency, error_occured: false, has_parent_transaction: false, id: 992001,
      integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false,
      is_standalone_payment: true, is_voided: false, order: 777, owner: 555, pending: false,
      source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
      success: true, special_reference: `order:${o.id}`,
    };
    const src = obj.source_data;
    const fields = [
      obj.amount_cents, obj.created_at, obj.currency, obj.error_occured, obj.has_parent_transaction, obj.id,
      obj.integration_id, obj.is_3d_secure, obj.is_auth, obj.is_capture, obj.is_refunded,
      obj.is_standalone_payment, obj.is_voided, obj.order, obj.owner, obj.pending,
      src.pan, src.sub_type, src.type, obj.success,
    ];
    const hmac = createHmac('sha512', secret).update(fields.map((f) => String(f ?? '')).join('')).digest('hex');
    const send = () => t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj });
    const [a, b] = await Promise.all([send(), send()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const statuses = [a.body.status, b.body.status].sort();
    expect(statuses).toEqual(['duplicate', 'paid']);
    const rows = await t.prisma.paymentTransaction.count({ where: { providerRef: '992001' } });
    expect(rows).toBe(1);
  });

  it('7. the same transaction with success true and "true" is one event, not two', async () => {
    const { order } = await setup();
    const o = await order();
    const secret = process.env.PAYMOB_HMAC_SECRET ?? 'test-paymob-hmac-secret';
    const base = {
      amount_cents: Math.round(Number(o.total) * 100), created_at: '2026-12-04T15:00:00.000000',
      currency: o.currency, error_occured: false, has_parent_transaction: false, id: 993001,
      integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false,
      is_standalone_payment: true, is_voided: false, order: 777, owner: 555, pending: false,
      source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
      special_reference: `order:${o.id}`,
    };
    const sign = (success: boolean | string) => {
      const src = base.source_data;
      const fields = [
        base.amount_cents, base.created_at, base.currency, base.error_occured, base.has_parent_transaction, base.id,
        base.integration_id, base.is_3d_secure, base.is_auth, base.is_capture, base.is_refunded,
        base.is_standalone_payment, base.is_voided, base.order, base.owner, base.pending,
        src.pan, src.sub_type, src.type, success,
      ];
      return createHmac('sha512', secret).update(fields.map((f) => String(f ?? '')).join('')).digest('hex');
    };
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${sign(true)}`)
      .send({ obj: { ...base, success: true } }).expect(200);
    const second = await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${sign('true')}`)
      .send({ obj: { ...base, success: 'true' } });
    expect(second.status).toBe(200);
    expect(second.body.status).toBe('duplicate');
    const rows = await t.prisma.paymentTransaction.count({ where: { providerRef: '993001' } });
    expect(rows).toBe(1);
  });

  it('8. the version token moves on every write, and a stale version writes nothing', async () => {
    const { owner, cashier, courierA, order, orderUrl } = await setup();
    const o = await order({ type: 'DELIVERY', customerAddress: '1 Race Street' });
    const version = async () =>
      (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id }, select: { version: true } })).version;
    expect(await version()).toBe(0);
    const edit = await t.http.patch(orderUrl(o.id)).set('Authorization', bearer(owner)).send({ customerName: 'after' }).expect(200);
    expect(edit.body.version).toBe(1);
    expect(await version()).toBe(1);
    await t.http.patch(`${orderUrl(o.id)}/courier-assignment`).set('Authorization', bearer(owner))
      .send({ courierUserId: courierA.userId }).expect(200);
    expect(await version()).toBe(2);
    // A delivery order is confirmed at creation, so the next step is PREPARING.
    await t.http.patch(`${orderUrl(o.id)}/status`).set('Authorization', bearer(owner)).send({ status: 'PREPARING' }).expect(200);
    expect(await version()).toBe(3);
    await t.http.post(`${orderUrl(o.id)}/collect`).set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH' }).expect(201);
    expect(await version()).toBe(4);
    // A write carrying a version the row has moved past matches nothing.
    const stale = await t.prisma.order.updateMany({ where: { id: o.id, version: 0 }, data: { customerName: 'stale' } });
    expect(stale.count).toBe(0);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).customerName).toBe('after');
  });

  it('9. the courier delivering while the cashier settles: one collection record, the loser is told', async () => {
    const { owner, cashier, courierA, rest, order, orderUrl } = await setup();
    const o = await order({ type: 'DELIVERY', customerAddress: '1 Race Street' });
    await t.http.patch(`${orderUrl(o.id)}/courier-assignment`).set('Authorization', bearer(owner))
      .send({ courierUserId: courierA.userId }).expect(200);
    for (const status of ['PREPARING', 'READY']) {
      await t.http.patch(`${orderUrl(o.id)}/status`).set('Authorization', bearer(owner)).send({ status }).expect(200);
    }
    const courierStatus = `/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/status`;
    await t.http.patch(courierStatus).set('Authorization', bearer(courierA)).send({ status: 'OUT_FOR_DELIVERY' }).expect(200);
    const versionBefore = (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).version;

    // Staging the overlap for real: hold the order's row lock, then start both
    // taps. Each request reads the order (reads never block), then waits on the
    // lock to write. They queue in the order they arrive, so the settle writes
    // first and the courier's delivery writes second, on the version it read
    // before the settle committed. That is the exact interleaving a till and a
    // courier phone produce, made deterministic instead of hoped for.
    const lock = t.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${rest.id}, true)`;
      await tx.$executeRaw`SELECT 1 FROM "Order" WHERE id = ${o.id}::uuid FOR UPDATE`;
      // Long enough that both requests read the order and queue on the lock,
      // so the outcome does not depend on how fast a request spins up.
      await new Promise((r) => setTimeout(r, 2500));
    });
    const settled = t.http.post(`${orderUrl(o.id)}/collect`).set('Authorization', bearer(cashier))
      .send({ collectedMethod: 'CASH' }).then((r) => r);
    await new Promise((r) => setTimeout(r, 400));
    const delivered = t.http.patch(courierStatus).set('Authorization', bearer(courierA))
      .send({ status: 'COMPLETED', collectedMethod: 'CASH' }).then((r) => r);
    await lock;
    const [settledRes, deliveredRes] = await Promise.all([settled, delivered]);

    expect(settledRes.status).toBe(201);
    expect([deliveredRes.status, deliveredRes.body.code]).toEqual([409, 'ORDER_CHANGED']);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    // The cashier's collection record survives the courier's late write.
    expect(row.collectedByUserId).toBe(cashier.userId);
    expect(row.collectedMethod).toBe('CASH');
    expect(row.version).toBe(versionBefore + 1);
    expect(await t.prisma.orderStatusLog.count({ where: { orderId: o.id, status: 'COMPLETED' } })).toBe(0);

    // He taps again, now reading the settled order: the delivery goes through
    // and the cashier's record is still the one on the order.
    const retry = await t.http.patch(courierStatus).set('Authorization', bearer(courierA))
      .send({ status: 'COMPLETED', collectedMethod: 'CASH' });
    expect(retry.status).toBe(200);
    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.status).toBe('COMPLETED');
    expect(after.collectedByUserId).toBe(cashier.userId);
    expect(await t.prisma.orderStatusLog.count({ where: { orderId: o.id, status: 'COMPLETED' } })).toBe(1);
  });

  it('10. an order that arrives after the undelivered count still blocks the close', async () => {
    const { cashier, rest, order } = await setup();
    await t.prisma.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId: rest.id, userId: cashier.userId } },
      data: { phone: '01111111111' },
    });
    const shift = (await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`)
      .set('Authorization', bearer(cashier))
      .send({ deviceId: 'till-a', name: 'Ali', phone: '01111111111', pin: '1234', openingCash: 100 })
      .expect(201)).body;

    // Hold the shift row: the close reads its undelivered count (zero), then
    // waits on the lock to write. The counter order lands inside that gap.
    const lock = t.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${rest.id}, true)`;
      await tx.$executeRaw`SELECT 1 FROM "Shift" WHERE id = ${shift.id}::uuid FOR UPDATE`;
      await new Promise((r) => setTimeout(r, 2500));
    });
    const closing = t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift.id}/close`)
      .set('Authorization', bearer(cashier)).send({ countedCash: 100 }).then((r) => r);
    await new Promise((r) => setTimeout(r, 400));
    const arriving = order({ customerName: 'late' }); // started, not awaited: it has to race the close
    await lock;
    const closed = await closing;
    const arrived = await arriving;

    // The invariant, whatever order they finished in: a closed shift never holds
    // an undelivered order. Today the close wins this race and the order lands in it.
    const undelivered = await t.prisma.order.count({
      where: { shiftId: shift.id, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
    });
    expect(undelivered).toBe(0);
    const attached = await t.prisma.order.findUniqueOrThrow({ where: { id: arrived.id }, select: { shiftId: true } });
    if (closed.status === 201) expect(attached.shiftId).toBeNull();
    else expect([closed.status, closed.body.code]).toEqual([409, 'SHIFT_HAS_UNDELIVERED']);
  });
});
