import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';
import { AnalyticsService } from '../../src/analytics/analytics.service';

describe('Analytics: event ingestion + daily aggregates (e2e)', () => {
  /** Calendar date (YYYY-MM-DD) of an instant in an IANA zone. */
  function localDateStr(instant: Date, tz: string): string {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  }
  let t: TestApp;
  let analytics: AnalyticsService;
  beforeAll(async () => {
    t = await createTestApp();
    analytics = t.app.get(AnalyticsService);
  });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  /** Builds a published menu with one category + one product; returns ids + slug. */
  let n = 0;
  async function publishedMenu() {
    const { accessToken } = await registerAndLogin(t.http, 'owner@analytics.com');
    const rest = await createRestaurant(t.http, accessToken, `Analytics Bistro ${++n}`);
    const menu = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', `Bearer ${accessToken}`).send({ name: 'Main' }).expect(201);
    const cat = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.body.id}/categories`)
      .set('Authorization', `Bearer ${accessToken}`).send({ name: 'Mains' }).expect(201);
    const prod = await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.body.id}/products`)
      .set('Authorization', `Bearer ${accessToken}`).send({ name: 'Koshari', basePrice: 45 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.body.id}/publish`)
      .set('Authorization', `Bearer ${accessToken}`).expect(201);
    return { accessToken, rest, categoryId: cat.body.id as string, productId: prod.body.id as string };
  }

  it('owner order stats: totals, series, breakdowns, peak hours, top products', async () => {
    const { accessToken, rest, productId } = await publishedMenu();
    const auth = { Authorization: `Bearer ${accessToken}` };
    const order = (phone: string, qty: number) => t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: 'Cu', customerPhone: phone, items: [{ productId, quantity: qty }],
    }).expect(201);
    await order('01011110000', 2); // 90
    await order('01011110000', 1); // 45, same returning customer
    await order('01011110001', 1); // 45
    await order('01011110002', 1); // 45, cancelled below
    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set(auth).expect(200);
    const toCancel = list.body.find((o: { customerPhone: string }) => o.customerPhone === '01011110002');
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${toCancel.id}/status`).set(auth)
      .send({ status: 'CANCELLED' }).expect(200);

    const stats = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/orders?days=7`).set(auth).expect(200);
    expect(stats.body.totals).toEqual({ orders: 3, cancelled: 1, revenue: 180, avgOrderValue: 60 });
    expect(stats.body.customers).toEqual({ unique: 2, returning: 1 });
    expect(stats.body.statusBreakdown).toMatchObject({ NEW: 3, CANCELLED: 1 });
    expect(stats.body.typeBreakdown).toEqual({ PICKUP: 4 });
    expect(stats.body.series).toHaveLength(7);
    // Default zone is Africa/Cairo: "today" is the Cairo calendar date.
    const today = localDateStr(new Date(), 'Africa/Cairo');
    expect(stats.body.series.find((r: { date: string }) => r.date === today)).toMatchObject({ orders: 3, revenue: 180 });
    expect(stats.body.topProducts).toEqual([{ name: 'Koshari', quantity: 4, revenue: 180 }]);
    expect(stats.body.peakHours).toHaveLength(24);
    expect(stats.body.peakHours.reduce((a: number, h: { count: number }) => a + h.count, 0)).toBe(4);

    await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/orders`).expect(401);
  });

  it('buckets peak hours and the day series in the restaurant timezone', async () => {
    const { accessToken, rest, productId } = await publishedMenu();
    const auth = { Authorization: `Bearer ${accessToken}` };

    // Invalid zones are rejected; a valid one persists.
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set(auth).send({ timezone: 'Mars/Olympus_Mons' }).expect(400);
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set(auth).send({ timezone: 'America/New_York' }).expect(200);
    const got = await t.http.get(`/api/v1/restaurants/${rest.id}`).set(auth).expect(200);
    expect(got.body.timezone).toBe('America/New_York');

    await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: 'Cu', customerPhone: '01011110009', items: [{ productId, quantity: 1 }],
    }).expect(201);
    // Pin the order to a fixed recent instant so the expected bucket is stable.
    const pinned = new Date(Date.now() - 2 * 3600 * 1000);
    await t.prisma.order.updateMany({ where: { restaurantId: rest.id }, data: { createdAt: pinned } });

    const stats = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/orders?days=2`).set(auth).expect(200);
    const localDate = localDateStr(pinned, 'America/New_York');
    const localHour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(pinned));
    expect(stats.body.series.find((r: { date: string }) => r.date === localDate)).toMatchObject({ orders: 1 });
    expect(stats.body.peakHours[localHour].count).toBe(1);
    expect(stats.body.peakHours.reduce((a: number, h: { count: number }) => a + h.count, 0)).toBe(1);
  });

  it('ingests events publicly and rolls them up into daily aggregates', async () => {
    const { accessToken, rest, categoryId, productId } = await publishedMenu();
    const ev = (body: object) => t.http.post(`/api/v1/public/menus/${rest.slug}/events`).send(body);

    await ev({ type: 'view', visitorKey: 'v1', deviceType: 'mobile' }).expect(202);
    await ev({ type: 'view', visitorKey: 'v1' }).expect(202);
    await ev({ type: 'view', visitorKey: 'v2' }).expect(202);
    await ev({ type: 'product_view', productId, visitorKey: 'v1' }).expect(202);
    await ev({ type: 'product_view', productId, visitorKey: 'v2' }).expect(202);
    await ev({ type: 'category_view', categoryId, visitorKey: 'v2' }).expect(202);
    await ev({ type: 'qr_scan', deviceType: 'mobile' }).expect(202);

    const rollup = await analytics.rollupDay(new Date());
    expect(rollup.restaurants).toBe(1);

    const overview = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/overview?days=7`)
      .set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(overview.body.totals).toEqual({ menuViews: 3, qrScans: 1, uniqueVisitors: 2 });
    expect(overview.body.series).toHaveLength(1);

    const products = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/popular-products`)
      .set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(products.body[0]).toMatchObject({ id: productId, name: 'Koshari', views: 2 });

    const categories = await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/popular-categories`)
      .set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(categories.body[0]).toMatchObject({ id: categoryId, name: 'Mains', views: 1 });
  });

  it('rolls menu events into restaurant-local days, not UTC days', async () => {
    const { accessToken, rest } = await publishedMenu();
    const auth = { Authorization: `Bearer ${accessToken}` };
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set(auth).send({ timezone: 'America/New_York' }).expect(200);

    // 2026-12-01T02:00Z is 2026-11-30 21:00 in New York (EST, UTC-5): the
    // event belongs to Nov 30 locally but Dec 1 in UTC.
    const instant = new Date('2026-12-01T02:00:00.000Z');
    await t.prisma.menuEvent.create({ data: { restaurantId: rest.id, type: 'view', occurredAt: instant } });

    const rollup = await analytics.rollupDay(instant);
    expect(rollup.restaurants).toBe(1);

    const rows = await t.prisma.dailyAnalytics.findMany({ where: { restaurantId: rest.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].date.toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(rows[0].menuViews).toBe(1);
  });

  it('rejects invalid event types and unknown slugs', async () => {
    const { rest } = await publishedMenu();
    await t.http.post(`/api/v1/public/menus/${rest.slug}/events`).send({ type: 'hack' }).expect(400);
    await t.http.post('/api/v1/public/menus/no-such-place/events').send({ type: 'view' }).expect(404);
  });

  it('rejects events for products of another restaurant (no cross-tenant counts)', async () => {
    const a = await publishedMenu();
    const b = await publishedMenu();
    await t.http.post(`/api/v1/public/menus/${a.rest.slug}/events`)
      .send({ type: 'product_view', productId: b.productId }).expect(404);
  });

  it('analytics endpoints require auth and tenant membership', async () => {
    const { rest } = await publishedMenu();
    await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/overview`).expect(401);
    const other = await registerAndLogin(t.http, 'other@analytics.com');
    await t.http.get(`/api/v1/restaurants/${rest.id}/analytics/overview`)
      .set('Authorization', `Bearer ${other.accessToken}`).expect(404); // tenant guard hides existence
  });

  it('R-6: ingestion is rate-limited per IP (61st event in a minute -> 429)', async () => {
    const { rest } = await publishedMenu();
    await t.rateLimit.resetAll(); // window starts now, not during an earlier test
    // Fire concurrently: Redis INCR is atomic, so exactly 60 pass and 1 is
    // rejected. A sequential loop can exceed the 60s window under full-suite
    // load (the key expires mid-loop and the count resets) - that was the
    // historical flake, not a product bug.
    const results = await Promise.all(
      Array.from({ length: 61 }, () =>
        t.http.post(`/api/v1/public/menus/${rest.slug}/events`).send({ type: 'view' })),
    );
    // Ingestion acknowledges with 202 (queued), not 201.
    expect(results.filter((r) => r.status === 202)).toHaveLength(60);
    expect(results.filter((r) => r.status === 429)).toHaveLength(1);
  });

  it('T-060: API responses carry security headers (helmet)', async () => {
    const res = await t.http.get('/api/v1/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['content-security-policy']).toContain('default-src');
    expect(res.headers['strict-transport-security']).toContain('max-age');
  });
});
