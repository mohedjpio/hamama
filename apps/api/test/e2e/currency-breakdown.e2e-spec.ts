import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The dashboard's currency analysis: one line per currency with orders on
 * record, each labelled with the currency stored on those orders, and never a
 * combined figure across currencies.
 */
describe('Currency analysis (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  let n = 900;
  const order = (restId: string, data: Record<string, unknown>) =>
    t.prisma.order.create({
      data: {
        restaurantId: restId, orderNumber: n++, customerName: 'Guest', customerPhone: '01000000000',
        status: 'COMPLETED', type: 'PICKUP', paymentMethod: 'CASH', ...data,
      } as never,
    });

  it('one line per currency, each in its own money, and no combined total', async () => {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Currency Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');

    // Three EGP orders (100 + 100 + 100, one on card) and two SAR orders (200 + 200).
    await order(rest.id, { currency: 'EGP', subtotal: 100, total: 100, collectedMethod: 'CASH', collectedAt: new Date(), collectedByUserId: cashier.userId });
    await order(rest.id, { currency: 'EGP', subtotal: 100, total: 100, collectedMethod: 'CASH', collectedAt: new Date(), collectedByUserId: cashier.userId });
    await order(rest.id, { currency: 'EGP', subtotal: 100, total: 100, type: 'DELIVERY', collectedMethod: 'CARD', collectedAt: new Date(), collectedByUserId: cashier.userId });
    await order(rest.id, { currency: 'SAR', subtotal: 200, total: 200, type: 'DINE_IN', collectedMethod: 'CASH', collectedAt: new Date(), collectedByUserId: cashier.userId });
    await order(rest.id, { currency: 'SAR', subtotal: 200, total: 200, type: 'DELIVERY', collectedMethod: 'CASH', collectedAt: new Date(), collectedByUserId: cashier.userId });
    // A cancelled SAR order took no money and is in nothing.
    await order(rest.id, { currency: 'SAR', subtotal: 500, total: 500, status: 'CANCELLED' });

    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/currencies?period=today`)
      .set('Authorization', bearer(manager)).expect(200);

    expect(res.body.currencies).toHaveLength(2);
    const egp = res.body.currencies.find((c: { currency: string }) => c.currency === 'EGP');
    const sar = res.body.currencies.find((c: { currency: string }) => c.currency === 'SAR');

    // Each line is its own money: EGP 300 over 3 orders, SAR 400 over 2.
    expect(egp).toMatchObject({ sales: 300, orders: 3, avgOrderValue: 100 });
    expect(sar).toMatchObject({ sales: 400, orders: 2, avgOrderValue: 200 });
    expect(egp.byMethod).toEqual([
      { method: 'CASH', count: 2, amount: 200 },
      { method: 'CARD', count: 1, amount: 100 },
    ]);
    expect(sar.byMethod).toEqual([{ method: 'CASH', count: 2, amount: 400 }]);
    // Ties on amount fall back to a stable type order, so compare as sets.
    const byType = (a: { type: string; count: number; amount: number }[]) => [...a].sort((x, y) => x.type.localeCompare(y.type));
    expect(byType(egp.byType)).toEqual(byType([
      { type: 'PICKUP', count: 2, amount: 200 },
      { type: 'DELIVERY', count: 1, amount: 100 },
    ]));
    expect(byType(sar.byType)).toEqual(byType([
      { type: 'DELIVERY', count: 1, amount: 200 },
      { type: 'DINE_IN', count: 1, amount: 200 },
    ]));
    // Each currency's own splits add up to its own total, so nothing is
    // dropped from a line.
    for (const line of [egp, sar]) {
      const sum = (rows: { amount: number }[]) => rows.reduce((a, r) => a + r.amount, 0);
      expect(sum(line.byMethod)).toBe(line.sales);
      expect(sum(line.byType)).toBe(line.sales);
    }

    // No total anywhere adds the two together: 700 exists only as an artefact
    // and never appears in the payload.
    expect(JSON.stringify(res.body)).not.toContain('700');
    expect(res.body.currencies.reduce((s: number, c: { sales: number }) => s + c.sales, 0)).toBe(700);

    // A restaurant that has only one currency gets one line.
    const single = await createRestaurant(t.http, owner.accessToken, 'Single Bistro');
    await order(single.id, { currency: 'EGP', subtotal: 50, total: 50, collectedMethod: 'CASH', collectedAt: new Date() });
    const one = await t.http.get(`/api/v1/restaurants/${single.id}/reports/currencies?period=today`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(one.body.currencies).toHaveLength(1);
    expect(one.body.currencies[0]).toMatchObject({ currency: 'EGP', sales: 50, orders: 1 });

    // A custom range is honoured, and half a range is refused rather than
    // quietly falling back to a period nobody asked for.
    const custom = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/currencies?period=custom&from=2000-01-01&to=2100-01-01`)
      .set('Authorization', bearer(manager)).expect(200);
    expect(custom.body.period).toEqual({ kind: 'custom', from: '2000-01-01', to: '2100-01-01' });
    expect(custom.body.currencies).toHaveLength(2);
    await t.http.get(`/api/v1/restaurants/${rest.id}/reports/currencies?period=custom&from=2000-01-01`)
      .set('Authorization', bearer(manager)).expect(400);
    await t.http.get(`/api/v1/restaurants/${rest.id}/reports/currencies?period=custom&from=yesterday&to=today`)
      .set('Authorization', bearer(manager)).expect(400);

    // A cashier cannot read it: money reporting is manager and up.
    await t.http.get(`/api/v1/restaurants/${rest.id}/reports/currencies?period=today`)
      .set('Authorization', bearer(cashier)).expect(403);
  });
});
