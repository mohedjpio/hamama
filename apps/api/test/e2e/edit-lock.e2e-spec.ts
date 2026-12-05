import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The order edit lock: one restaurant-wide password, set by a manager or the
 * owner, gates editing and cancelling an order. Taking the money and marking an
 * order delivered never ask for it.
 */
describe('Order edit lock (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Lock Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    return { owner, rest, cashier, manager };
  }
  const pwUrl = (id: string) => `/api/v1/restaurants/${id}/order-edit-password`;
  const order = (restaurantId: string, n: number, over: Record<string, unknown> = {}) =>
    t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'PICKUP', status: 'CONFIRMED', customerName: 'Mona', customerPhone: '01099887766',
        subtotal: 100, total: 100, currency: 'EGP', ...over,
      } as never,
    });
  const cancel = (restId: string, id: string, who: { accessToken: string }, editPassword?: string) =>
    t.http.patch(`/api/v1/restaurants/${restId}/orders/${id}/status`).set('Authorization', bearer(who))
      .send({ status: 'CANCELLED', ...(editPassword ? { editPassword } : {}) });

  it('1. the manager sets the password; the cashier cannot, and cannot read it back', async () => {
    const { rest, cashier, manager } = await setup();
    const before = await t.http.get(pwUrl(rest.id)).set('Authorization', bearer(manager)).expect(200);
    expect(before.body.isSet).toBe(false);
    const set = await t.http.put(pwUrl(rest.id)).set('Authorization', bearer(manager)).send({ password: 'shifts-2026' }).expect(200);
    expect(set.body.isSet).toBe(true);
    const after = await t.http.get(pwUrl(rest.id)).set('Authorization', bearer(manager)).expect(200);
    expect(after.body).toEqual({ isSet: true });
    // nothing readable, and the cashier may not touch it
    expect(JSON.stringify(after.body)).not.toContain('shifts-2026');
    await t.http.put(pwUrl(rest.id)).set('Authorization', bearer(cashier)).send({ password: 'mine-1234' }).expect(403);
    await t.http.get(pwUrl(rest.id)).set('Authorization', bearer(cashier)).expect(403);
  });

  it('2. a cashier cannot cancel without the password, and a wrong one changes nothing', async () => {
    const { rest, cashier, manager } = await setup();
    await t.http.put(pwUrl(rest.id)).set('Authorization', bearer(manager)).send({ password: 'shifts-2026' }).expect(200);
    const unpaid = await order(rest.id, 1, { paymentMethod: 'CASH', paymentStatus: 'UNPAID' });

    const none = await cancel(rest.id, unpaid.id, cashier).expect(403);
    expect(none.body.code).toBe('EDIT_PASSWORD_REQUIRED');
    const wrong = await cancel(rest.id, unpaid.id, cashier, 'not-the-password').expect(401);
    expect(wrong.body.code).toBe('EDIT_PASSWORD_INVALID');
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: unpaid.id } })).status).toBe('CONFIRMED');

    // even an unpaid order needs it now: the old cashier-cancels-unpaid rule is superseded
    const ok = await cancel(rest.id, unpaid.id, cashier, 'shifts-2026').expect(200);
    expect(ok.body.status).toBe('CANCELLED');
  });

  it('3. with no password set at all, a cashier cancel is refused with a clear code', async () => {
    const { rest, cashier } = await setup();
    const o = await order(rest.id, 1);
    const res = await cancel(rest.id, o.id, cashier).expect(409);
    expect(res.body.code).toBe('EDIT_PASSWORD_NOT_SET');
  });

  it('4. taking the money and marking delivered never ask for the password', async () => {
    const { rest, cashier, manager } = await setup();
    await t.http.put(pwUrl(rest.id)).set('Authorization', bearer(manager)).send({ password: 'shifts-2026' }).expect(200);
    const o = await order(rest.id, 1, { status: 'READY', paymentMethod: 'CASH', paymentStatus: 'UNPAID' });

    // the money: no password on the request
    const collected = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${o.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH' }).expect(201);
    expect(collected.body.status).toBe('COMPLETED');
    // and a plain delivered move on a delivery order is free too
    const d = await order(rest.id, 2, { type: 'DELIVERY', status: 'OUT_FOR_DELIVERY' });
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${d.id}/status`).set('Authorization', bearer(cashier))
      .send({ status: 'COMPLETED', collectedMethod: 'CASH' }).expect(200);
  });

  it('5. cashier and manager are asked for the password, the owner is not; clearing it locks both out', async () => {
    const { rest, cashier, manager, owner } = await setup();
    await t.http.put(pwUrl(rest.id)).set('Authorization', bearer(manager)).send({ password: 'shifts-2026' }).expect(200);
    const a = await order(rest.id, 1);
    expect((await cancel(rest.id, a.id, manager).expect(403)).body.code).toBe('EDIT_PASSWORD_REQUIRED');
    expect((await cancel(rest.id, a.id, manager, 'not-the-one').expect(401)).body.code).toBe('EDIT_PASSWORD_INVALID');
    await cancel(rest.id, a.id, manager, 'shifts-2026').expect(200);
    const o = await order(rest.id, 2);
    await cancel(rest.id, o.id, owner).expect(200);

    const cleared = await t.http.delete(pwUrl(rest.id)).set('Authorization', bearer(manager)).expect(200);
    expect(cleared.body.isSet).toBe(false);
    const b = await order(rest.id, 3);
    // with the lock off there is nothing to type: cashier and manager are stopped, the owner is not
    expect((await cancel(rest.id, b.id, cashier).expect(409)).body.code).toBe('EDIT_PASSWORD_NOT_SET');
    expect((await cancel(rest.id, b.id, manager).expect(409)).body.code).toBe('EDIT_PASSWORD_NOT_SET');
    await cancel(rest.id, b.id, owner).expect(200);
  });
});
