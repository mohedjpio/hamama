import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * Cashier shifts: the code opens the shift, the shift lives on the server until
 * the cashier closes it, one open shift per till, a shift cannot close with its
 * own undelivered orders, and closing hands back three separate reports.
 */
describe('Shifts (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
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

  it('1. the code is the gate: no code set, wrong code, and a phone that is not the holder', async () => {
    const { rest, cashier, owner } = await setup();
    // the owner is a member too, and nobody gave him a code
    const none = await open(rest.id, owner, { deviceId: 'till-a', pin: '1234' }).expect(400);
    expect(none.body.code).toBe('SHIFT_PIN_NOT_SET');
    const wrong = await open(rest.id, cashier, { deviceId: 'till-a', pin: '9999' }).expect(401);
    expect(wrong.body.code).toBe('SHIFT_PIN_INVALID');
    // the phone on the staff record wins over a typed one
    await t.prisma.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId: rest.id, userId: cashier.userId } },
      data: { phone: '01111111111' },
    });
    const mismatch = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01222222222' }).expect(400);
    expect(mismatch.body.code).toBe('SHIFT_PHONE_MISMATCH');
    const ok = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111' }).expect(201);
    expect(ok.body.status).toBe('OPEN');
    expect(ok.body.deviceId).toBe('till-a');
  });

  it('2. one open shift per till: two cashiers on two tills work side by side, the same till cannot', async () => {
    const { rest, cashier, manager } = await setup();
    const a = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234' }).expect(201);
    const dup = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234' }).expect(409);
    expect(dup.body.code).toBe('SHIFT_ALREADY_OPEN');
    // the manager covering the second till opens his own at the same time
    const b = await open(rest.id, manager, { deviceId: 'till-b', pin: '5678' }).expect(201);
    expect(b.body.id).not.toBe(a.body.id);
    const openNow = await t.http.get(`${shifts(rest.id)}/open`).set('Authorization', bearer(manager)).expect(200);
    expect(openNow.body.map((s: { id: string }) => s.id).sort()).toEqual([a.body.id, b.body.id].sort());
  });

  it('3. the shift survives the browser: current reads the row back, per till', async () => {
    const { rest, cashier, manager } = await setup();
    const a = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234' }).expect(201);
    const again = await t.http.get(`${shifts(rest.id)}/current?deviceId=till-a`).set('Authorization', bearer(cashier)).expect(200);
    expect(again.body.id).toBe(a.body.id);
    // the other cashier on another till sees no shift of his own
    const other = await t.http.get(`${shifts(rest.id)}/current?deviceId=till-b`).set('Authorization', bearer(manager)).expect(200);
    expect(other.body?.id ?? null).toBeNull();
    expect(await t.prisma.shift.count({ where: { id: a.body.id, status: 'OPEN' } })).toBe(1);
  });

  it('4. a counter order belongs to the till shift, and it blocks the close until delivered', async () => {
    const { rest, cashier, manager } = await setup();
    const shift = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', openingCash: 100 }).expect(201);

    const m = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } as never });
    const c = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: m.id, name: 'Mains', isActive: true } as never });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: c.id, name: 'Kebab', basePrice: 50, isAvailable: true } as never,
    });
    const created = await t.http.post(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier)).send({
      deviceId: 'till-a', type: 'PICKUP', customerName: 'Walk in', customerPhone: '01099887766',
      items: [{ productId: product.id, quantity: 2 }],
    }).expect(201);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(row.shiftId).toBe(shift.body.id);

    // the shift owns one undelivered order, so the close is refused
    const blocked = await t.http.post(`${shifts(rest.id)}/${shift.body.id}/close`).set('Authorization', bearer(cashier))
      .send({ countedCash: 200 }).expect(409);
    expect(blocked.body.code).toBe('SHIFT_HAS_UNDELIVERED');
    expect((await t.prisma.shift.findUniqueOrThrow({ where: { id: shift.body.id } })).status).toBe('OPEN');

    // taking the money delivers a pickup order in the same call
    const paidRaw = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${created.body.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH' });
    if (paidRaw.status !== 201) console.log('COLLECT FAILED', paidRaw.status, JSON.stringify(paidRaw.body));
    const paid = paidRaw;
    expect(paid.status).toBe(201);
    expect(paid.body.status).toBe('COMPLETED');
    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(after.collectedByUserId).toBe(cashier.userId);
    expect(after.collectedAt).not.toBeNull();

    // now it closes, and hands back three reports
    const closed = await t.http.post(`${shifts(rest.id)}/${shift.body.id}/close`).set('Authorization', bearer(cashier))
      .send({ countedCash: 200 }).expect(201);
    expect(closed.body.status).toBe('CLOSED');
    expect(closed.body.reports.map((r: { kind: string }) => r.kind)).toEqual(['income', 'items', 'drawer']);
    const [income, items, drawer] = closed.body.reports;
    expect(income.collected).toBe(100);
    expect(items.rows[0]).toMatchObject({ name: 'Kebab', quantity: 2, amount: 100 });
    expect(items.grandTotal).toBe(100);
    // opening 100 + cash 100 = 200 expected, 200 counted: no difference
    expect(drawer.expected).toBe(200);
    expect(drawer.difference).toBe(0);

    // the manager sees the closed shift in the log with the same money
    const log = await t.http.get(shifts(rest.id)).set('Authorization', bearer(manager)).expect(200);
    const mine = log.body.find((s: { id: string }) => s.id === shift.body.id);
    expect(mine.money.collected).toBe(100);
    expect(mine.money.cashDifference).toBe(0);
    expect(mine.money.undelivered).toBe(0);
  });

  it('5. the log is manager and up; a manager closes a cashier\'s shift and it cannot close twice', async () => {
    const { rest, cashier, manager } = await setup();
    const shift = await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234' }).expect(201);
    await t.http.get(shifts(rest.id)).set('Authorization', bearer(cashier)).expect(403);
    // a manager closes it for him
    const byManager = await t.http.post(`${shifts(rest.id)}/${shift.body.id}/close`).set('Authorization', bearer(manager))
      .send({ note: 'closed by manager' }).expect(201);
    expect(byManager.body.closedByUserId).toBe(manager.userId);
    expect(byManager.body.closeNote).toBe('closed by manager');
    // and the same shift cannot close twice
    const twice = await t.http.post(`${shifts(rest.id)}/${shift.body.id}/close`).set('Authorization', bearer(manager))
      .send({}).expect(409);
    expect(twice.body.code).toBe('SHIFT_NOT_OPEN');
  });

  it('a closed shift is history: the cashier loses it, the manager and owner keep it', async () => {
    const { rest, cashier, manager, owner } = await setup();
    const opened = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    await t.http.post(`${shifts(rest.id)}/${opened.id}/close`).set('Authorization', bearer(cashier)).send({ countedCash: 0 }).expect(201);
    const detail = (who: { accessToken: string }) => t.http.get(`${shifts(rest.id)}/${opened.id}`).set('Authorization', bearer(who));
    const reports = (who: { accessToken: string }) => t.http.get(`${shifts(rest.id)}/${opened.id}/reports`).set('Authorization', bearer(who));
    // the cashier who worked it can no longer read it
    expect((await detail(cashier)).status).toBe(404);
    expect((await reports(cashier)).status).toBe(404);
    // he cannot browse the shift log either
    expect((await t.http.get(shifts(rest.id)).set('Authorization', bearer(cashier))).status).toBe(403);
    // the manager and the owner still can
    await detail(manager).expect(200);
    await reports(manager).expect(200);
    await detail(owner).expect(200);
    // and his own open shift is still his to read
    const again = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    await t.http.get(`${shifts(rest.id)}/${again.id}`).set('Authorization', bearer(cashier)).expect(200);
  });

  it('a closed till refuses a counter order, and an external order joins the next shift once', async () => {
    const { rest, cashier, manager } = await setup();
    const first = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    await t.http.post(`${shifts(rest.id)}/${first.id}/close`).set('Authorization', bearer(cashier)).send({ countedCash: 0 }).expect(201);
    // the cashier cannot ring up an order on a closed till
    const refused = await t.http.post(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier))
      .send({ deviceId: 'till-a', items: [{ productId: '00000000-0000-0000-0000-000000000000', quantity: 1 }], type: 'PICKUP', customerName: 'Late', customerPhone: '01055550000' });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('SHIFT_CLOSED_CANNOT_ORDER');
    // an order from outside still arrives, unassigned, while the till is shut
    const external = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 700, type: 'DELIVERY', status: 'COMPLETED',
        customerName: 'From the platform', customerPhone: '01099887766', subtotal: 45, total: 45, currency: 'EGP',
        paymentMethod: 'ONLINE', paymentStatus: 'PAID', createdByUserId: null, shiftId: null,
      } as never,
    });
    const second = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    // it joins the shift that opened after it, once
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: external.id } })).shiftId).toBe(second.id);
    const money2 = (await t.http.get(`${shifts(rest.id)}/${second.id}`).set('Authorization', bearer(manager)).expect(200)).body.money;
    expect(money2.byMethod).toEqual([{ method: 'ONLINE', count: 1, amount: 45 }]);
    // and it does not follow into the shift after that
    await t.http.post(`${shifts(rest.id)}/${second.id}/close`).set('Authorization', bearer(cashier)).send({ countedCash: 0 }).expect(201);
    const third = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    const money3 = (await t.http.get(`${shifts(rest.id)}/${third.id}`).set('Authorization', bearer(manager)).expect(200)).body.money;
    expect(money3.byMethod).toEqual([]);
  });

  it('a closed shift moves nothing, and shows the cashier nothing, until it opens', async () => {
    const { rest, cashier, manager } = await setup();
    const first = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    await t.http.post(`${shifts(rest.id)}/${first.id}/close`).set('Authorization', bearer(cashier)).send({ countedCash: 0 }).expect(201);
    const stuck = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 710, type: 'PICKUP', status: 'CONFIRMED',
        customerName: 'Stuck', customerPhone: '01099887766', subtotal: 45, total: 45, currency: 'EGP',
        paymentMethod: 'CASH', shiftId: first.id,
      } as never,
    });
    const collect = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${stuck.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH' });
    expect([collect.status, collect.body.code]).toEqual([409, 'ORDER_SHIFT_CLOSED']);
    const deliver = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${stuck.id}/status`)
      .set('Authorization', bearer(cashier)).send({ status: 'READY' });
    expect([deliver.status, deliver.body.code]).toEqual([409, 'ORDER_SHIFT_CLOSED']);
    const queued = await t.prisma.order.create({
      data: {
        restaurantId: rest.id, orderNumber: 711, type: 'DELIVERY', status: 'CONFIRMED',
        customerName: 'Queued', customerPhone: '01099887766', subtotal: 45, total: 45, currency: 'EGP',
        paymentMethod: 'ONLINE', paymentStatus: 'PAID', createdByUserId: null, shiftId: null,
      } as never,
    });
    const board = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier)).expect(200);
    expect(board.body).toEqual([]);
    const second = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: queued.id } })).shiftId).toBe(second.id);
    const after = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier)).expect(200);
    expect(after.body.map((o: { id: string }) => o.id)).toContain(queued.id);
    const money = (await t.http.get(`${shifts(rest.id)}/${second.id}`).set('Authorization', bearer(manager)).expect(200)).body.money;
    expect(money.byMethod).toEqual([{ method: 'ONLINE', count: 1, amount: 45 }]);
  });
  it('7. a closed till refuses the owner and the manager too, and a restaurant that never opened one still rings orders', async () => {
    const { owner, rest, cashier, manager } = await setup();
    const m = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } as never });
    const c = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: m.id, name: 'Mains', isActive: true } as never });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: c.id, name: 'Kebab', basePrice: 50, isAvailable: true } as never,
    });
    const ring = (who: { accessToken: string }, body: Record<string, unknown>, id = rest.id, pid = product.id) =>
      t.http.post(`/api/v1/restaurants/${id}/orders`).set('Authorization', bearer(who))
        .send({ type: 'PICKUP', customerName: 'Walk in', customerPhone: '01099887766', items: [{ productId: pid, quantity: 1 }], ...body });

    // a till that was opened once and is now shut
    const first = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    await t.http.post(`${shifts(rest.id)}/${first.id}/close`).set('Authorization', bearer(cashier)).send({ countedCash: 0 }).expect(201);

    // the cashier was already refused; now the manager and the owner are too
    for (const who of [cashier, manager, owner]) {
      const refused = await ring(who, { deviceId: 'till-a' });
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('SHIFT_CLOSED_CANNOT_ORDER');
    }
    // the owner is refused on a device that never had a shift as well, so the
    // guard is not only matching the till the cashier happened to use
    const noDevice = await ring(owner, {});
    expect(noDevice.status).toBe(409);
    expect(noDevice.body.code).toBe('SHIFT_CLOSED_CANNOT_ORDER');
    expect(await t.prisma.order.count({ where: { restaurantId: rest.id } })).toBe(0);

    // the refusal is about the till, not about the role: once a till is open the
    // owner rings one up and it belongs to that shift
    const reopened = (await open(rest.id, cashier, { deviceId: 'till-a', pin: '1234', phone: '01111111111', openingCash: 0 }).expect(201)).body;
    const byOwner = await ring(owner, { deviceId: 'till-a' }).expect(201);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: byOwner.body.id } })).shiftId).toBe(reopened.id);

    // and a restaurant that has never opened a shift is untouched by the rule
    const owner2 = await registerAndLogin(t.http, 'owner2@shop.com', 'Owner Two');
    const rest2 = await createRestaurant(t.http, owner2.accessToken, 'No Shift Diner');
    await upgradeToPro(t.prisma, rest2.id);
    const cashier2 = await addStaff(t, rest2.id, 'CASHIER', 'cash2@shop.com');
    const m2 = await t.prisma.menu.create({ data: { restaurantId: rest2.id, name: 'Main', status: 'PUBLISHED' } as never });
    const c2 = await t.prisma.category.create({ data: { restaurantId: rest2.id, menuId: m2.id, name: 'Mains', isActive: true } as never });
    const p2 = await t.prisma.product.create({
      data: { restaurantId: rest2.id, categoryId: c2.id, name: 'Tea', basePrice: 10, isAvailable: true } as never,
    });
    const ok = await ring(cashier2, { deviceId: 'till-x' }, rest2.id, p2.id).expect(201);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: ok.body.id } })).shiftId).toBeNull();
  });
});
