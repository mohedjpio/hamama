import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/** Cashier rules, stage 1: phone on active orders only, cancel unpaid only, own collected cash, delay flags, courier lock. */
describe('Cashier rules (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;
  // A cashier's board is the shift he has open, so these orders live in one.
  let shiftId = '';

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Cash Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const shift = await t.prisma.shift.create({
      data: { restaurantId: rest.id, userId: cashier.userId, deviceId: 'till-a', status: 'OPEN', openingCash: 0 } as never,
    });
    shiftId = shift.id;
    return { owner, rest, cashier, manager, shift };
  }
  const order = (restaurantId: string, n: number, over: Record<string, unknown> = {}) =>
    t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'DELIVERY', status: 'NEW', customerName: 'Mona', customerPhone: '01099887766',
        customerAddress: '12 Nasr St', subtotal: 100, total: 100, currency: 'EGP', shiftId, ...over,
      } as never,
    });
  const base = (id: string) => `/api/v1/restaurants/${id}/orders`;

  it('1. cashier sees the customer phone only on READY / OUT_FOR_DELIVERY; manager always', async () => {
    const { rest, cashier, manager } = await setup();
    const statuses = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];
    for (let i = 0; i < statuses.length; i++) await order(rest.id, i + 1, { status: statuses[i] });
    const list = await t.http.get(base(rest.id)).set('Authorization', bearer(cashier)).expect(200);
    for (const o of list.body) {
      const active = o.status === 'READY' || o.status === 'OUT_FOR_DELIVERY';
      expect(o.customerPhone).toBe(active ? '01099887766' : null);
    }
    const mgr = await t.http.get(base(rest.id)).set('Authorization', bearer(manager)).expect(200);
    expect(mgr.body.every((o: { customerPhone: string }) => o.customerPhone === '01099887766')).toBe(true);
    const newOne = list.body.find((o: { status: string }) => o.status === 'NEW');
    const one = await t.http.get(`${base(rest.id)}/${newOne.id}`).set('Authorization', bearer(cashier)).expect(200);
    expect(one.body.customerPhone).toBeNull();
    // a status change response does not leak it either
    const moved = await t.http.patch(`${base(rest.id)}/${newOne.id}/status`).set('Authorization', bearer(cashier)).send({ status: 'CONFIRMED' }).expect(200);
    expect(moved.body.customerPhone).toBeNull();
  });

  it('2. cashier cancels unpaid orders but not paid ones; manager can cancel a paid one', async () => {
    const { rest, cashier, manager, owner } = await setup();
    // Cancelling is an edit now: the cashier needs the restaurant's edit password.
    await t.http.put(`/api/v1/restaurants/${rest.id}/order-edit-password`).set('Authorization', bearer(owner))
      .send({ password: 'editpass' }).expect(200);
    const cash = await order(rest.id, 1, { paymentMethod: 'CASH', paymentStatus: 'UNPAID' });
    const pending = await order(rest.id, 2, { paymentMethod: 'ONLINE', paymentStatus: 'PENDING' });
    const paid = await order(rest.id, 3, { paymentMethod: 'ONLINE', paymentStatus: 'PAID' });
    const cancel = (id: string, who = cashier) =>
      t.http.patch(`${base(rest.id)}/${id}/status`).set('Authorization', bearer(who)).send({ status: 'CANCELLED', editPassword: 'editpass' });
    await cancel(cash.id).expect(200);
    await cancel(pending.id).expect(200);
    const denied = await cancel(paid.id).expect(403);
    expect(denied.body.code).toBe('CANCEL_PAID_NEEDS_MANAGER');
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe('NEW');
    await cancel(paid.id, manager).expect(200);
  });

  it('3. cashier sees only the cash they collected themselves', async () => {
    const { rest, cashier, manager } = await setup();
    const o1 = await order(rest.id, 1, { status: 'READY', type: 'PICKUP' });
    const o2 = await order(rest.id, 2, { status: 'READY', type: 'PICKUP', total: 40, subtotal: 40 });
    await t.http.patch(`${base(rest.id)}/${o1.id}/status`).set('Authorization', bearer(cashier)).send({ status: 'COMPLETED', collectedMethod: 'CASH' }).expect(200);
    await t.http.patch(`${base(rest.id)}/${o2.id}/status`).set('Authorization', bearer(manager)).send({ status: 'COMPLETED', collectedMethod: 'CASH' }).expect(200);
    const mine = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/my-collected`).set('Authorization', bearer(cashier)).expect(200);
    expect(mine.body.totalCollected).toBe(100);
    expect(mine.body.paidOnline.count).toBe(0);
    const all = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`).set('Authorization', bearer(manager)).expect(200);
    expect(all.body.totalCollected).toBe(140);
    await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`).set('Authorization', bearer(cashier)).expect(403);
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
    await t.http.get(`/api/v1/restaurants/${rest.id}/reports/my-collected`).set('Authorization', bearer(kitchen)).expect(403);
  });

  it('4. delayed flag uses the restaurant delay limit', async () => {
    const { rest, cashier } = await setup();
    await t.prisma.restaurant.update({ where: { id: rest.id }, data: { courierDelayMinutes: 30 } });
    const late = await order(rest.id, 1, { status: 'READY' });
    const fresh = await order(rest.id, 2, { status: 'READY' });
    const closed = await order(rest.id, 3, { status: 'PREPARING' });
    const ago = (m: number) => new Date(Date.now() - m * 60000);
    await t.prisma.orderStatusLog.create({ data: { orderId: late.id, status: 'READY', at: ago(31) } as never });
    await t.prisma.orderStatusLog.create({ data: { orderId: fresh.id, status: 'READY', at: ago(10) } as never });
    const list = await t.http.get(base(rest.id)).set('Authorization', bearer(cashier)).expect(200);
    const by = (id: string) => list.body.find((o: { id: string }) => o.id === id);
    expect(by(late.id).delayed).toBe(true);
    expect(by(fresh.id).delayed).toBe(false);
    expect(by(closed.id).delayed).toBe(false);
    await t.prisma.restaurant.update({ where: { id: rest.id }, data: { courierDelayMinutes: 60 } });
    const again = await t.http.get(base(rest.id)).set('Authorization', bearer(cashier)).expect(200);
    expect(again.body.find((o: { id: string }) => o.id === late.id).delayed).toBe(false);
  });

  it('5. cashier cannot change the courier once out for delivery; manager can; courier is picked, not typed', async () => {
    const { rest, cashier, manager } = await setup();
    const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
    const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
    const o = await order(rest.id, 1, { status: 'READY', courierUserId: c1.userId });
    // assignment goes through the order edit password for cashier and manager
    await t.http.put(`/api/v1/restaurants/${rest.id}/order-edit-password`).set('Authorization', bearer(manager)).send({ password: 'gate-2026' }).expect(200);
    const assign = (who: typeof cashier, courierUserId: string | null) =>
      t.http.patch(`${base(rest.id)}/${o.id}/courier-assignment`).set('Authorization', bearer(who)).send({ courierUserId, editPassword: 'gate-2026' });
    await assign(cashier, c2.userId).expect(200); // still fine while READY
    await t.prisma.order.update({ where: { id: o.id }, data: { status: 'OUT_FOR_DELIVERY' } });
    expect((await assign(cashier, c1.userId).expect(409)).body.code).toBe('COURIER_LOCKED');
    expect((await assign(cashier, null).expect(409)).body.code).toBe('COURIER_LOCKED');
    await assign(manager, c1.userId).expect(200);
  });

  it('5b. the courier is picked from the list: name and phone come from his account; typing is refused', async () => {
    const { rest, cashier, manager } = await setup();
    const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
    await t.http.put(`/api/v1/restaurants/${rest.id}/order-edit-password`).set('Authorization', bearer(manager)).send({ password: 'gate-2026' }).expect(200);
    await t.prisma.restaurantMember.update({ where: { restaurantId_userId: { restaurantId: rest.id, userId: c1.userId } }, data: { phone: '+20 101 111 2222' } });
    const o = await order(rest.id, 1, { status: 'READY', courierName: 'old typed name', courierPhone: '201000000000' });
    const typed = await t.http.patch(`${base(rest.id)}/${o.id}/courier`).set('Authorization', bearer(cashier)).send({ name: 'Sami', phone: '01011112222' }).expect(400);
    expect(typed.body.code).toBe('COURIER_FROM_LIST_ONLY');
    // old typed data stays readable until a courier is picked
    const list = await t.http.get(base(rest.id)).set('Authorization', bearer(cashier)).expect(200);
    expect(list.body[0].courierName).toBe('old typed name');
    const picked = await t.http.patch(`${base(rest.id)}/${o.id}/courier-assignment`).set('Authorization', bearer(cashier)).send({ courierUserId: c1.userId, editPassword: 'gate-2026' }).expect(200);
    expect(picked.body.courierPhone).toBe('201011112222');
    expect(picked.body.courierName).not.toBe('old typed name');
  });

  describe('counter orders', () => {
    async function menu(restaurantId: string) {
      const m = await t.prisma.menu.create({ data: { restaurantId, name: 'Main', status: 'PUBLISHED' } as never });
      const c = await t.prisma.category.create({ data: { restaurantId, menuId: m.id, name: 'Mains', isActive: true } as never });
      const mk = (name: string, basePrice: number, over: Record<string, unknown> = {}) =>
        t.prisma.product.create({ data: { restaurantId, categoryId: c.id, name, basePrice, isAvailable: true, ...over } as never });
      return { kebab: await mk('Kebab', 120), tea: await mk('Tea', 30), off: await mk('Off', 10, { isAvailable: false }) };
    }
    const post = (restaurantId: string, who: { accessToken: string }, body: Record<string, unknown>) =>
      t.http.post(base(restaurantId)).set('Authorization', bearer(who)).send(body);

    it('a cashier keys in a walk-in order: priced from the DB, CONFIRMED, cash, unpaid, phone visible to its creator', async () => {
      const { rest, cashier, manager } = await setup();
      // a counter order needs an open till whoever rings it, so the manager gets
      // his own before he keys one in
      await t.prisma.shift.create({
        data: { restaurantId: rest.id, userId: manager.userId, deviceId: 'till-b', status: 'OPEN', openingCash: 0 } as never,
      });
      const { kebab, tea } = await menu(rest.id);
      const res = await post(rest.id, cashier, {
        items: [{ productId: kebab.id, quantity: 2 }, { productId: tea.id, quantity: 1 }],
        customerName: 'Walk In', customerPhone: '+20 10 1234 5678', total: 1, unitPrice: 1,
      });
      expect(res.status).toBe(400); // client-sent prices are rejected, not trusted
      const ok = await post(rest.id, cashier, {
        items: [{ productId: kebab.id, quantity: 2 }, { productId: tea.id, quantity: 1 }],
        customerName: 'Walk In', customerPhone: '+20 10 1234 5678',
      }).expect(201);
      expect(Number(ok.body.total)).toBe(270);
      expect(ok.body.status).toBe('CONFIRMED');
      expect(ok.body.type).toBe('PICKUP');
      expect(ok.body.paymentMethod).toBe('CASH');
      expect(ok.body.paymentStatus).toBe('UNPAID');
      expect(ok.body.customerPhone).toBe('201012345678');
      expect(ok.body.customerAddress).toBeNull();
      expect(ok.body.createdByUserId).toBeTruthy();
      const logs = await t.prisma.orderStatusLog.findMany({ where: { orderId: ok.body.id }, orderBy: { at: 'asc' } });
      expect(logs.map((l) => l.status)).toEqual(['NEW', 'CONFIRMED']);
      // the creating cashier keeps the phone in the list and after completion
      const list = await t.http.get(base(rest.id)).set('Authorization', bearer(cashier)).expect(200);
      expect(list.body.find((o: { id: string }) => o.id === ok.body.id).customerPhone).toBe('201012345678');
      // an online order from the same cashier's view still hides it (rule 1 untouched)
      const other = await order(rest.id, 50, { status: 'CONFIRMED' });
      const again = await t.http.get(`${base(rest.id)}/${other.id}`).set('Authorization', bearer(cashier)).expect(200);
      expect(again.body.customerPhone).toBeNull();
      // sequential numbers, manager can create too
      const second = await post(rest.id, manager, { items: [{ productId: tea.id, quantity: 1 }], customerName: 'Phone Caller', customerPhone: '01099887766', type: 'DELIVERY', customerAddress: '5 Nile St' }).expect(201);
      expect(second.body.orderNumber).toBe(51); // continues after the highest number (50)
      expect(second.body.customerAddress).toBe('5 Nile St');
    });

    it('requires name and phone, accepts a missing address, rejects bad items and other roles', async () => {
      const { rest, cashier } = await setup();
      const { kebab, off } = await menu(rest.id);
      const items = [{ productId: kebab.id, quantity: 1 }];
      expect((await post(rest.id, cashier, { items, customerPhone: '01099887766' }).expect(400)).body.message.join(' ')).toMatch(/customerName/);
      await post(rest.id, cashier, { items, customerName: 'Mona' }).expect(400);
      await post(rest.id, cashier, { items, customerName: 'Mona', customerPhone: '123' }).expect(400);
      await post(rest.id, cashier, { items: [], customerName: 'Mona', customerPhone: '01099887766' }).expect(400);
      expect((await post(rest.id, cashier, { items: [{ productId: off.id, quantity: 1 }], customerName: 'Mona', customerPhone: '01099887766' }).expect(400)).body.code).toBe('ORDER_ITEM_UNAVAILABLE');
      await post(rest.id, cashier, { items, customerName: 'Mona', customerPhone: '01099887766', type: 'DELIVERY' }).expect(201); // delivery without address allowed
      const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
      const courier = await addStaff(t, rest.id, 'COURIER', 'cou@shop.com');
      await post(rest.id, kitchen, { items, customerName: 'Mona', customerPhone: '01099887766' }).expect(403);
      await post(rest.id, courier, { items, customerName: 'Mona', customerPhone: '01099887766' }).expect(403);
    });

    it('a product from another restaurant is refused, delivery zones apply, the kitchen sees it with no customer data', async () => {
      const { rest, cashier } = await setup();
      const { kebab } = await menu(rest.id);
      const o2 = await registerAndLogin(t.http, 'o2@shop.com', 'O2');
      const rest2 = await createRestaurant(t.http, o2.accessToken, 'Other');
      await upgradeToPro(t.prisma, rest2.id);
      const foreign = (await menu(rest2.id)).tea;
      expect((await post(rest.id, cashier, { items: [{ productId: foreign.id, quantity: 1 }], customerName: 'Mona', customerPhone: '01099887766' }).expect(400)).body.code).toBe('ORDER_ITEM_UNAVAILABLE');
      const zone = await t.prisma.deliveryZone.create({ data: { restaurantId: rest.id, name: 'Zone A', fee: 15, minOrder: 0, isActive: true } as never });
      const items = [{ productId: kebab.id, quantity: 1 }];
      expect((await post(rest.id, cashier, { items, customerName: 'Mona', customerPhone: '01099887766', type: 'DELIVERY' }).expect(400)).body.code).toBe('DELIVERY_ZONE_REQUIRED');
      const withZone = await post(rest.id, cashier, { items, customerName: 'Mona', customerPhone: '01099887766', type: 'DELIVERY', deliveryZoneId: zone.id }).expect(201);
      expect(Number(withZone.body.total)).toBe(135);
      const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
      const k = await t.http.get(base(rest.id)).set('Authorization', bearer(kitchen)).expect(200);
      expect(k.body).toHaveLength(1);
      expect(JSON.stringify(k.body)).not.toMatch(/01099887766|Mona|total/);
    });
  });
});
