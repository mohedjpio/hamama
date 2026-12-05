import { PrismaClient } from '@prisma/client';
import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The close is one transaction: the shift row, its three reports and the
 * carry-over of unpaid table orders either all happen or none of them do.
 *
 * The first test proves it by making the carry fail inside the transaction (a
 * trigger on "Order" that refuses every shiftId -> null update) and showing the
 * shift is still open, still answers the till, and nothing moved. With the
 * trigger gone the same close goes through and the carry lands with it.
 *
 * The second test adds up a whole shift by hand and holds the income, items and
 * drawer reports to that figure: cash, card and online, pickup, delivery and
 * dine-in, a delivery fee, a till discount and a cancelled order.
 */
describe('Shift close: atomic, and its cash adds up (e2e)', () => {
  let t: TestApp;
  // The trigger is DDL, which the app role (the client under test) cannot run.
  const su = new PrismaClient();
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await dropFault(); await su.$disconnect(); await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Shift Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const setPin = (userId: string, pin: string) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${userId}/pin`)
        .set('Authorization', bearer(owner)).send({ pin }).expect(200);
    await setPin(cashier.userId, '1234');
    await setPin(manager.userId, '5678');
    return { owner, rest, cashier, manager };
  }
  const shifts = (id: string) => `/api/v1/restaurants/${id}/shifts`;
  const open = (restId: string, who: { accessToken: string }, body: Record<string, unknown>) =>
    t.http.post(`${shifts(restId)}/open`).set('Authorization', bearer(who)).send({
      name: 'Ali', phone: '01000000000', ...body,
    });

  // The injected fault: any update that would take an order off a shift throws.
  const FAULT = 'test_shift_carry_fault';
  const installFault = async () => {
    await su.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION ${FAULT}() RETURNS trigger AS $fn$
       BEGIN RAISE EXCEPTION 'injected failure: the carry-over'; END $fn$ LANGUAGE plpgsql`);
    await su.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${FAULT}_trg ON "Order"`);
    await su.$executeRawUnsafe(
      `CREATE TRIGGER ${FAULT}_trg BEFORE UPDATE ON "Order" FOR EACH ROW
       WHEN (OLD."shiftId" IS NOT NULL AND NEW."shiftId" IS NULL)
       EXECUTE FUNCTION ${FAULT}()`);
  };
  async function dropFault() {
    await su.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${FAULT}_trg ON "Order"`);
    await su.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${FAULT}()`);
  }

  let orderNumber = 800;
  /** An order written straight into the till, with the money already settled unless said otherwise. */
  const order = (restId: string, data: Record<string, unknown>) =>
    t.prisma.order.create({
      data: {
        restaurantId: restId, orderNumber: orderNumber++, customerName: 'Guest', customerPhone: '01000000000',
        currency: 'EGP', status: 'COMPLETED', ...data,
      } as never,
    });
  const item = (orderId: string, productName: string, unitPrice: number, quantity: number) =>
    t.prisma.orderItem.create({
      data: { orderId, productName, unitPrice, quantity, lineTotal: unitPrice * quantity } as never,
    });

  it('1. a failure between the close and the carry leaves the shift open and nothing moved', async () => {
    const { rest, cashier } = await setup();
    const shift = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', openingCash: 100 }).expect(201)).body;

    // A table that has not paid yet: it belongs to this till and must carry to
    // the next one. A table that paid at the till stays on this shift forever.
    const unpaid = await order(rest.id, { type: 'DINE_IN', tableLabel: 'T3', subtotal: 60, total: 60, shiftId: shift.id });
    const paid = await order(rest.id, {
      type: 'DINE_IN', tableLabel: 'T4', subtotal: 40, total: 40, shiftId: shift.id,
      collectedMethod: 'CASH', collectedAt: new Date(), collectedByUserId: cashier.userId,
    });

    await installFault();
    const failed = await t.http.post(`${shifts(rest.id)}/${shift.id}/close`).set('Authorization', bearer(cashier))
      .send({ countedCash: 140 });
    console.log('close with the carry failing ->', failed.status, JSON.stringify(failed.body));
    expect(failed.status).toBe(500);
    await dropFault();

    // The shift did not close: no status, no count, no closer written on it.
    const still = await t.prisma.shift.findUniqueOrThrow({ where: { id: shift.id } });
    expect(still.status).toBe('OPEN');
    expect(still.closedAt).toBeNull();
    expect(still.countedCash).toBeNull();
    expect(still.closedByUserId).toBeNull();
    // Nothing moved: both table orders still sit on the open shift.
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: unpaid.id } })).shiftId).toBe(shift.id);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: paid.id } })).shiftId).toBe(shift.id);
    // The till still answers as open, so the cashier can ring up on it.
    const current = await t.http.get(`${shifts(rest.id)}/current?deviceId=till-a`).set('Authorization', bearer(cashier)).expect(200);
    expect(current.body.id).toBe(shift.id);

    // With the fault gone the same close goes through, and the carry lands with it.
    const ok = await t.http.post(`${shifts(rest.id)}/${shift.id}/close`).set('Authorization', bearer(cashier))
      .send({ countedCash: 140 }).expect(201);
    expect(ok.body.status).toBe('CLOSED');
    expect(ok.body.carried).toEqual({ orders: 1 });
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: unpaid.id } })).shiftId).toBeNull();
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: paid.id } })).shiftId).toBe(shift.id);
  });

  it('2. a whole shift adds up: the three reports against a hand-computed figure', async () => {
    const { rest, cashier, manager } = await setup();
    const shift = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', openingCash: 200 }).expect(201)).body;
    const cash = { collectedMethod: 'CASH', collectedAt: new Date(), collectedByUserId: cashier.userId };

    // A  PICKUP   cash    2 Kebab (2 x 50)                                  = 100
    // B  DELIVERY cash    1 Kebab + 1 Tea (50 + 10) + 15 delivery fee        =  75
    // C  DINE_IN  card    2 Tea (2 x 10)                                     =  20
    // D  DELIVERY online  1 Kebab (50), paid online at the door              =  50
    // E  PICKUP   cash    2 Kebab (100) less 10 given off at the till        =  90
    // F  CANCELLED        1 Kebab (50): in nothing, out of nothing
    const a = await order(rest.id, { type: 'PICKUP', subtotal: 100, total: 100, shiftId: shift.id, ...cash });
    await item(a.id, 'Kebab', 50, 2);
    const b = await order(rest.id, { type: 'DELIVERY', subtotal: 60, deliveryFee: 15, total: 75, shiftId: shift.id, ...cash });
    await item(b.id, 'Kebab', 50, 1);
    await item(b.id, 'Tea', 10, 1);
    const c = await order(rest.id, {
      type: 'DINE_IN', tableLabel: 'T1', subtotal: 20, total: 20, shiftId: shift.id,
      collectedMethod: 'CARD', collectedAt: new Date(), collectedByUserId: cashier.userId,
    });
    await item(c.id, 'Tea', 10, 2);
    const d = await order(rest.id, {
      type: 'DELIVERY', subtotal: 50, total: 50, shiftId: shift.id, paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: new Date(),
    });
    await item(d.id, 'Kebab', 50, 1);
    const e = await order(rest.id, { type: 'PICKUP', subtotal: 100, total: 90, discountAmount: 10, shiftId: shift.id, ...cash });
    await item(e.id, 'Kebab', 50, 2);
    const f = await order(rest.id, { type: 'PICKUP', status: 'CANCELLED', subtotal: 50, total: 50, shiftId: shift.id });
    await item(f.id, 'Kebab', 50, 1);

    // By hand, before asking the app anything:
    //   items 100 + 60 + 20 + 50 + 100            = 330
    //   + delivery fee 15, - till discount 10     = 335 grand total
    //   collected 100 + 75 + 20 + 50 + 90         = 335
    //   cash only 100 + 75 + 90                   = 265
    //   drawer 200 opening + 265                  = 465 expected
    const closed = await t.http.post(`${shifts(rest.id)}/${shift.id}/close`).set('Authorization', bearer(cashier))
      .send({ countedCash: 465 }).expect(201);
    const [income, items, drawer] = closed.body.reports;

    expect(income.collected).toBe(335);
    expect(income.orders).toBe(5);
    expect(income.byMethod).toEqual([
      { method: 'CASH', count: 3, amount: 265 },
      { method: 'ONLINE', count: 1, amount: 50 },
      { method: 'CARD', count: 1, amount: 20 },
    ]);
    expect(income.byType).toEqual([
      { type: 'DELIVERY', count: 2, amount: 125 },
      { type: 'PICKUP', count: 2, amount: 190 },
      { type: 'DINE_IN', count: 1, amount: 20 },
    ]);
    // The rows reconcile: every channel's money adds up to what came in.
    expect(income.byType.reduce((n: number, r: { amount: number }) => n + r.amount, 0)).toBe(335);

    expect(items.rows).toEqual([
      { name: 'Kebab', variantName: null, quantity: 6, amount: 300 },
      { name: 'Tea', variantName: null, quantity: 3, amount: 30 },
    ]);
    expect(items.itemsTotal).toBe(330);
    expect(items.deliveryFees).toBe(15);
    expect(items.discounts).toBe(10);
    expect(items.grandTotal).toBe(335);
    expect(items.orderCount).toBe(5);

    expect(drawer.openingCash).toBe(200);
    expect(drawer.cashCollected).toBe(265);
    expect(drawer.expected).toBe(465);
    expect(drawer.countedCash).toBe(465);
    expect(drawer.difference).toBe(0);

    // The log the manager reads carries the same figures, not a second opinion.
    const log = await t.http.get(shifts(rest.id)).set('Authorization', bearer(manager)).expect(200);
    const mine = log.body.find((s: { id: string }) => s.id === shift.id);
    expect(mine.money.collected).toBe(335);
    expect(mine.money.orders).toBe(5);
    expect(mine.money.cashDifference).toBe(0);
    expect(mine.money.undelivered).toBe(0);
  });
});
