import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The per-day "collected by method" report: real Postgres, real HTTP, and a
 * check that it reads fresh data instead of the 45s orders-stats cache.
 */
describe('Collected by method report (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;
  const now = new Date();
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 3600 * 1000);

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Report Bistro');
    await upgradeToPro(t.prisma, rest.id);
    return { owner, rest };
  }

  const order = (restaurantId: string, n: number, over: Record<string, unknown>) =>
    t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'DELIVERY', status: 'COMPLETED', customerName: 'Mona',
        customerPhone: '01099887766', customerAddress: '12 Nasr St', subtotal: 100, total: 100, currency: 'EGP',
        ...over,
      } as never,
    });

  it('splits one local day by method, counts online-paid separately, and leaves other days out', async () => {
    const { owner, rest } = await setup();
    await order(rest.id, 1, { total: 100, collectedMethod: 'CASH', collectedAt: now, collectedByUserId: owner.userId });
    await order(rest.id, 2, { total: 250, collectedMethod: 'CASH', collectedAt: now });
    await order(rest.id, 3, { total: 300, collectedMethod: 'INSTAPAY', collectedAt: now });
    await order(rest.id, 4, { total: 90, collectedMethod: 'CARD', collectedAt: twoDaysAgo });
    await order(rest.id, 5, { total: 400, paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: now });
    // a cancelled order with a method from long ago must not count today
    await order(rest.id, 6, { total: 55, status: 'CANCELLED', collectedMethod: 'CASH', collectedAt: now });

    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`)
      .set('Authorization', bearer(owner)).expect(200);
    const body = res.body as { date: string; methods: { method: string; count: number; amount: number }[]; totalCollected: number; paidOnline: { count: number; amount: number } };
    expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.methods).toEqual([
      { method: 'CASH', count: 2, amount: 350 },
      { method: 'INSTAPAY', count: 1, amount: 300 },
    ]);
    expect(body.totalCollected).toBe(650);
    expect(body.paidOnline).toEqual({ count: 1, amount: 400 });

    // an explicit date reaches the other day
    // The report windows by the restaurant's timezone, so the date asked for must
    // be that local date - not the UTC one, which is a day behind after midnight.
    const otherDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(twoDaysAgo);
    const older = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected?date=${otherDay}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(older.body.methods).toEqual([{ method: 'CARD', count: 1, amount: 90 }]);
    expect(older.body.paidOnline).toEqual({ count: 0, amount: 0 });

    // a malformed date is refused
    const bad = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected?date=3-12-2026`)
      .set('Authorization', bearer(owner)).expect(400);
    expect(bad.body.code).toBe('DATE_INVALID');
  });

  it('reads fresh on every call, never the 45s orders-stats cache', async () => {
    const { owner, rest } = await setup();
    await order(rest.id, 1, { total: 100, collectedMethod: 'CASH', collectedAt: now });
    const first = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`).set('Authorization', bearer(owner)).expect(200);
    expect(first.body.totalCollected).toBe(100);
    // a delivery lands right after; the next read must see it, not a cached copy
    await order(rest.id, 2, { total: 40, collectedMethod: 'EWALLET', collectedAt: new Date() });
    const second = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`).set('Authorization', bearer(owner)).expect(200);
    expect(second.body.totalCollected).toBe(140);
    expect(second.body.methods).toContainEqual({ method: 'EWALLET', count: 1, amount: 40 });
    // and the orders-stats cache is still its own thing: two calls agree with each other
    const a = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/orders?days=7`).set('Authorization', bearer(owner)).expect(200);
    const b = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/orders?days=7`).set('Authorization', bearer(owner)).expect(200);
    expect(a.body).toEqual(b.body);
  });

  it('is manager and up only: cashier, kitchen and courier are refused', async () => {
    const { owner, rest } = await setup();
    await order(rest.id, 1, { total: 100, collectedMethod: 'CASH', collectedAt: now });
    for (const role of ['CASHIER', 'KITCHEN', 'COURIER'] as const) {
      const staff = await addStaff(t, rest.id, role, `${role.toLowerCase()}@shop.com`);
      const res = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`).set('Authorization', bearer(staff));
      expect([role, res.status]).toEqual([role, 403]);
    }
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected`).set('Authorization', bearer(manager)).expect(200);
  });
});
