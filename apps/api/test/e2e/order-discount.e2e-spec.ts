import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * A discount at the till is real money: the order's total drops, the money
 * collected drops with it, and the shift close, the channel split and the day
 * report all carry the discounted figure and never the pre-discount one. It is
 * gated by the restaurant's order edit password exactly like editing an order.
 */
describe('Order discount (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup(opts: { withPassword?: boolean } = {}) {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Discount Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const setPin = (userId: string, pin: string) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${userId}/pin`)
        .set('Authorization', bearer(owner)).send({ pin }).expect(200);
    await setPin(cashier.userId, '1234');
    await setPin(manager.userId, '5678');
    // The restaurant's one order edit password, set by the manager.
    if (opts.withPassword !== false) {
      await t.http.put(`/api/v1/restaurants/${rest.id}/order-edit-password`)
        .set('Authorization', bearer(manager)).send({ password: 'shifts-2026' }).expect(200);
    }

    const menu = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } as never });
    const cat = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains', isActive: true } as never });
    const kebab = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Kebab', basePrice: 50, isAvailable: true } as never,
    });
    const tea = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Tea', basePrice: 15, isAvailable: true } as never,
    });
    return { owner, rest, cashier, manager, kebab, tea };
  }

  const removeDiscount = (restId: string, orderId: string, who: { accessToken: string }, body: Record<string, unknown> = {}) =>
    t.http.delete(`/api/v1/restaurants/${restId}/orders/${orderId}/discount`)
      .set('Authorization', bearer(who)).send(body);

  const discount = (restId: string, orderId: string, who: { accessToken: string }, body: Record<string, unknown>) =>
    t.http.post(`/api/v1/restaurants/${restId}/orders/${orderId}/discount`)
      .set('Authorization', bearer(who)).send(body);

  /** A counter order: 3 Kebab + 2 Tea = 180, on the till's own shift. */
  async function counterOrder(restId: string, who: { accessToken: string }, ids: { kebab: string; tea: string }) {
    const created = await t.http.post(`/api/v1/restaurants/${restId}/orders`).set('Authorization', bearer(who)).send({
      deviceId: 'till-a', type: 'PICKUP', customerName: 'Walk in', customerPhone: '01099887766',
      items: [{ productId: ids.kebab, quantity: 3 }, { productId: ids.tea, quantity: 2 }],
    }).expect(201);
    return created.body as { id: string; subtotal: string; total: string };
  }

  it('1. the money path: discount with the password, collect the discounted amount, close, and every report agrees', async () => {
    const { rest, owner, cashier, manager, kebab, tea } = await setup();
    // Opening cash is zero on purpose: then the pre-discount figure has no other
    // reason to appear anywhere in the close.
    const shift = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);

    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    expect(Number(order.subtotal)).toBe(180);
    expect(Number(order.total)).toBe(180);

    // 1a. no password: refused, and nothing moved.
    const none = await discount(rest.id, order.id, cashier, { kind: 'PERCENT', value: 25 }).expect(403);
    expect(none.body.code).toBe('EDIT_PASSWORD_REQUIRED');
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total)).toBe(180);

    // 1b. the wrong password: refused.
    const wrong = await discount(rest.id, order.id, cashier, { kind: 'PERCENT', value: 25, editPassword: 'nope-nope' }).expect(401);
    expect(wrong.body.code).toBe('EDIT_PASSWORD_INVALID');

    // 1c. with it: 25% of the 180 subtotal = 45 off, total 135.
    const applied = await discount(rest.id, order.id, cashier, { kind: 'PERCENT', value: 25, editPassword: 'shifts-2026', reason: 'regular' }).expect(201);
    expect(Number(applied.body.total)).toBe(135);
    expect(Number(applied.body.discountAmount)).toBe(45);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(Number(row.subtotal)).toBe(180);
    expect(Number(row.total)).toBe(135);
    expect(Number(row.discountAmount)).toBe(45);
    expect(row.discountKind).toBe('PERCENT');
    expect(Number(row.discountValue)).toBe(25);
    expect(row.discountReason).toBe('regular');
    expect(row.discountedByUserId).toBe(cashier.userId);
    expect(row.discountedAt).not.toBeNull();

    // 1d. the edit log entry stands on its own: before total, kind and value, after total, actor, password.
    const log = await t.prisma.orderEditLog.findFirstOrThrow({ where: { orderId: order.id } });
    expect(log.actorUserId).toBe(cashier.userId);
    const changes = log.changes as { field: string; from: string; to: string }[];
    const byField = Object.fromEntries(changes.map((c) => [c.field, c]));
    expect(byField.total).toEqual({ field: 'total', from: '180', to: '135' });
    expect(byField.discount).toEqual({ field: 'discount', from: '', to: 'PERCENT 25' });
    expect(byField.discountPassword).toEqual({ field: 'discountPassword', from: '', to: 'used' });

    // 1e. the money collected is the discounted amount.
    const collected = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${order.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH', deviceId: 'till-a' }).expect(201);
    expect(collected.body.status).toBe('COMPLETED');
    expect(Number(collected.body.total)).toBe(135);

    // 1f. the close carries 135 everywhere, and 180 nowhere. A manager closes it:
    // the channel split is his to see, not the cashier's.
    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}/close`)
      .set('Authorization', bearer(manager)).send({ countedCash: 135 }).expect(201);
    const [income, items, drawer] = closed.body.reports;
    expect(income.collected).toBe(135);
    expect(income.byMethod).toEqual([{ method: 'CASH', count: 1, amount: 135 }]);
    expect(income.byType.find((b: { type: string }) => b.type === 'PICKUP')).toMatchObject({ count: 1, amount: 135 });
    expect(income.channels.find((c: { channel: string }) => c.channel === 'PICKUP')).toMatchObject({ count: 1, amount: 135, share: 100 });
    expect(items.grandTotal).toBe(135);
    expect(items.discounts).toBe(45);
    expect(drawer.cashCollected).toBe(135);
    expect(drawer.expected).toBe(135);
    expect(drawer.difference).toBe(0);

    // The pre-discount figure is nowhere in the money: no total, split or channel says 180.
    const moneyFigures = [
      income.collected,
      ...income.byMethod.map((m: { amount: number }) => m.amount),
      ...income.byType.map((b: { amount: number }) => b.amount),
      ...income.channels.map((c: { amount: number }) => c.amount),
      items.grandTotal, items.deliveryFees,
      drawer.cashCollected, drawer.expected,
    ];
    expect(moneyFigures).not.toContain(180);
    // the lines themselves are listed at menu price, and they are what makes the discount visible
    expect(items.rows.map((r: { amount: number }) => r.amount).sort((a: number, b: number) => a - b)).toEqual([30, 150]);

    // 1g. the day report agrees: the money is 135, and the items report (what sold,
    // priced at the menu) shows the discount so its grand total is the money too.
    const day = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/day`).set('Authorization', bearer(owner)).expect(200);
    expect(day.body.amount).toBe(135);
    expect(day.body.byType.find((b: { type: string }) => b.type === 'PICKUP')).toMatchObject({ count: 1, amount: 135 });
    expect(day.body.channels.find((c: { channel: string }) => c.channel === 'PICKUP')).toMatchObject({ amount: 135, share: 100 });
    expect([day.body.amount, ...day.body.byType.map((b: { amount: number }) => b.amount), ...day.body.byMethod.map((m: { amount: number }) => m.amount)])
      .not.toContain(180);

    const dayItems = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/items`).set('Authorization', bearer(owner)).expect(200);
    expect(dayItems.body.totalAmount).toBe(180); // the items are listed at menu price
    expect(dayItems.body.discounts).toBe(45);
    expect(dayItems.body.grandTotal).toBe(135); // the money is not
    expect(dayItems.body.items.reduce((n: number, r: { amount: number }) => n + r.amount, 0)).toBe(180);
  });

  it('2. a discount never goes below zero, never lands on collected money, and the owner is asked like everyone else', async () => {
    const { rest, owner, cashier, manager, kebab, tea } = await setup();
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });

    // a fixed amount bigger than the bill is refused, not clamped
    const tooBig = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 200, editPassword: 'shifts-2026' }).expect(400);
    expect(tooBig.body.code).toBe('ORDER_DISCOUNT_TOO_LARGE');
    // nothing, or more than everything
    expect((await discount(rest.id, order.id, owner, { kind: 'PERCENT', value: 0, editPassword: 'shifts-2026' })).body.code).toBe('ORDER_DISCOUNT_INVALID');
    expect((await discount(rest.id, order.id, owner, { kind: 'PERCENT', value: 101, editPassword: 'shifts-2026' })).body.code).toBe('ORDER_DISCOUNT_INVALID');

    // the manager is asked, exactly like a cashier
    const mgr = await discount(rest.id, order.id, manager, { kind: 'AMOUNT', value: 20 }).expect(403);
    expect(mgr.body.code).toBe('EDIT_PASSWORD_REQUIRED');

    // the owner is asked like everyone else, and goes through with the password
    const ownerNoPw = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 20 }).expect(403);
    expect(ownerNoPw.body.code).toBe('EDIT_PASSWORD_REQUIRED');
    const byOwner = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 20, editPassword: 'shifts-2026' }).expect(201);
    expect(Number(byOwner.body.total)).toBe(160);
    const ownerLog = await t.prisma.orderEditLog.findFirstOrThrow({ where: { orderId: order.id } });
    expect((ownerLog.changes as { field: string; to: string }[]).find((c) => c.field === 'discountPassword')?.to).toBe('used');

    // the money is collected: the discount is closed off with it
    await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${order.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH', deviceId: 'till-a' }).expect(201);
    const after = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 10, editPassword: 'shifts-2026' }).expect(409);
    expect(after.body.code).toBe('ORDER_ALREADY_COLLECTED');
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total)).toBe(160);
  });

  it('3. editing the items re-takes a percentage on the new bill, and a fixed amount that no longer fits is refused', async () => {
    const { rest, owner, cashier, kebab, tea } = await setup();
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    await discount(rest.id, order.id, owner, { kind: 'PERCENT', value: 10, editPassword: 'shifts-2026' }).expect(201);
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total)).toBe(162);

    // one more kebab: subtotal 230, and the 10% follows it to 23
    const lines = await t.prisma.orderItem.findMany({ where: { orderId: order.id } });
    const kebabLine = lines.find((l) => l.productName === 'Kebab')!;
    const teaLine = lines.find((l) => l.productName === 'Tea')!;
    const withMore = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}`)
      .set('Authorization', bearer(owner)).send({
        items: [{ orderItemId: kebabLine.id, quantity: 4 }, { orderItemId: teaLine.id, quantity: 2 }],
      }).expect(200);
    expect(Number(withMore.body.subtotal)).toBe(230);
    expect(Number(withMore.body.discountAmount)).toBe(23);
    expect(Number(withMore.body.total)).toBe(207);

    // a fixed discount that is bigger than the new bill is refused rather than shrunk
    const second = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    await discount(rest.id, second.id, owner, { kind: 'AMOUNT', value: 170, editPassword: 'shifts-2026' }).expect(201);
    const secondLines = await t.prisma.orderItem.findMany({ where: { orderId: second.id } });
    const keepTea = secondLines.find((l) => l.productName === 'Tea')!;
    const shrink = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${second.id}`)
      .set('Authorization', bearer(owner)).send({ items: [{ orderItemId: keepTea.id, quantity: 1 }] }).expect(400);
    expect(shrink.body.code).toBe('ORDER_DISCOUNT_TOO_LARGE');
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: second.id } })).total)).toBe(10);
  });

  it('4. a wrong discount can be taken back off: the total, the reports and the receipt return to what they were', async () => {
    const { rest, owner, cashier, manager, kebab, tea } = await setup();
    const shift = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    await discount(rest.id, order.id, cashier, { kind: 'PERCENT', value: 25, editPassword: 'shifts-2026' }).expect(201);
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total)).toBe(135);

    // the gate is the same one: no password, then the wrong one, then the right one
    expect((await removeDiscount(rest.id, order.id, cashier)).body.code).toBe('EDIT_PASSWORD_REQUIRED');
    expect((await removeDiscount(rest.id, order.id, cashier, { editPassword: 'nope-nope' })).body.code).toBe('EDIT_PASSWORD_INVALID');
    // the manager is asked too
    expect((await removeDiscount(rest.id, order.id, manager)).body.code).toBe('EDIT_PASSWORD_REQUIRED');

    const removed = await removeDiscount(rest.id, order.id, cashier, { editPassword: 'shifts-2026' }).expect(200);
    expect(Number(removed.body.total)).toBe(180);
    expect(Number(removed.body.discountAmount)).toBe(0);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(Number(row.total)).toBe(180);
    expect(Number(row.discountAmount)).toBe(0);
    expect(row.discountKind).toBeNull();
    expect(row.discountValue).toBeNull();
    expect(row.discountReason).toBeNull();
    expect(row.discountedByUserId).toBeNull();
    expect(row.discountedAt).toBeNull();

    // the log carries both moves, and the removal stands on its own the same way
    const logs = await t.prisma.orderEditLog.findMany({ where: { orderId: order.id }, orderBy: { at: 'asc' } });
    expect(logs).toHaveLength(2);
    const removal = Object.fromEntries((logs[1].changes as { field: string; from: string; to: string }[]).map((c) => [c.field, c]));
    expect(removal.discount).toEqual({ field: 'discount', from: 'PERCENT 25', to: '' });
    expect(removal.total).toEqual({ field: 'total', from: '135', to: '180' });
    expect(removal.discountPassword).toEqual({ field: 'discountPassword', from: '', to: 'used' });
    expect(logs[1].actorUserId).toBe(cashier.userId);

    // the money and every report go back to the full amount
    await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${order.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH', deviceId: 'till-a' }).expect(201);
    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}/close`)
      .set('Authorization', bearer(manager)).send({ countedCash: 180 }).expect(201);
    const [income, items, drawer] = closed.body.reports;
    expect(income.collected).toBe(180);
    expect(income.byType.find((b: { type: string }) => b.type === 'PICKUP')).toMatchObject({ count: 1, amount: 180 });
    expect(income.channels.find((c: { channel: string }) => c.channel === 'PICKUP')).toMatchObject({ amount: 180, share: 100 });
    expect(items.grandTotal).toBe(180);
    expect(items.discounts).toBe(0);
    expect(drawer.expected).toBe(180);
    expect(drawer.difference).toBe(0);

    // and once the money is collected the removal is closed off with it
    const late = await removeDiscount(rest.id, order.id, owner, { editPassword: 'shifts-2026' }).expect(409);
    expect(late.body.code).toBe('ORDER_ALREADY_COLLECTED');

    // removing when there is nothing to remove changes nothing and writes nothing
    const shift2 = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const plain = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    const before = await t.prisma.orderEditLog.count({ where: { orderId: plain.id } });
    const noop = await removeDiscount(rest.id, plain.id, owner, { editPassword: 'shifts-2026' }).expect(200);
    expect(Number(noop.body.total)).toBe(180);
    expect(await t.prisma.orderEditLog.count({ where: { orderId: plain.id } })).toBe(before);
    // the untouched order is cancelled and the till closed, so the shift does not hang
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${plain.id}/status`)
      .set('Authorization', bearer(owner)).send({ status: 'CANCELLED' }).expect(200);
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift2.body.id}/close`)
      .set('Authorization', bearer(manager)).send({ countedCash: 0 }).expect(201);
  });

  it('5. the owner is asked for the discount password and refused without it', async () => {
    const { rest, owner, cashier, kebab, tea } = await setup();
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });

    const none = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 20 }).expect(403);
    expect(none.body.code).toBe('EDIT_PASSWORD_REQUIRED');
    const wrong = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 20, editPassword: 'not-it-at-all' }).expect(401);
    expect(wrong.body.code).toBe('EDIT_PASSWORD_INVALID');
    // and the removal is gated the same way, for the owner too
    const removal = await removeDiscount(rest.id, order.id, owner).expect(403);
    expect(removal.body.code).toBe('EDIT_PASSWORD_REQUIRED');
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total)).toBe(180);
  });

  it('6. the owner applies and removes a discount with the password, and both entries say it was used', async () => {
    const { rest, owner, cashier, kebab, tea } = await setup();
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });

    const applied = await discount(rest.id, order.id, owner, { kind: 'PERCENT', value: 10, editPassword: 'shifts-2026' }).expect(201);
    expect(Number(applied.body.total)).toBe(162);
    const removed = await removeDiscount(rest.id, order.id, owner, { editPassword: 'shifts-2026' }).expect(200);
    expect(Number(removed.body.total)).toBe(180);

    const logs = await t.prisma.orderEditLog.findMany({ where: { orderId: order.id }, orderBy: { at: 'asc' } });
    expect(logs).toHaveLength(2);
    for (const log of logs) {
      expect(log.actorUserId).toBe(owner.userId);
      expect((log.changes as { field: string; to: string }[]).find((c) => c.field === 'discountPassword')?.to).toBe('used');
    }
  });

  it('7. with no edit password set, the owner is refused with EDIT_PASSWORD_NOT_SET', async () => {
    const { rest, owner, cashier, kebab, tea } = await setup({ withPassword: false });
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });

    const res = await discount(rest.id, order.id, owner, { kind: 'AMOUNT', value: 20, editPassword: 'anything' }).expect(409);
    expect(res.body.code).toBe('EDIT_PASSWORD_NOT_SET');
    expect(Number((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total)).toBe(180);
  });
});
