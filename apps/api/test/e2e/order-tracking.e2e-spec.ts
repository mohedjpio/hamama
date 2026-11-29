import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Order tracking: the extended status flow (OUT_FOR_DELIVERY), courier
 * assignment, and the privacy rule that the public lookup only exposes the
 * courier while the order is on the road.
 */
describe('Order tracking + courier (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@track.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Track Bistro');
    const menu = await t.prisma.menu.create({
      data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' },
    });
    const cat = await t.prisma.category.create({
      data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' },
    });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Fries', basePrice: 50 },
    });
    const placed = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      items: [{ productId: product.id, quantity: 2 }],
      type: 'DELIVERY',
      customerName: 'Ahmed Hassan',
      customerPhone: '+2010 1111 2222',
      customerAddress: '15 Nile St, Dokki',
    });
    expect(placed.status).toBe(201);
    const order = await t.prisma.order.findFirst({ where: { restaurantId: rest.id } });
    return { owner, rest, order: order! };
  }

  const setStatus = (owner: { accessToken: string }, restId: string, orderId: string, status: string) =>
    t.http.patch(`/api/v1/restaurants/${restId}/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status });

  const lookup = (slug: string, orderNumber: number) =>
    t.http.get(`/api/v1/public/menus/${slug}/orders/${orderNumber}?phone=${encodeURIComponent('+2010 1111 2222')}`);

  it('walks the full flow: NEW -> CONFIRMED -> PREPARING -> READY -> OUT_FOR_DELIVERY -> COMPLETED', async () => {
    const { owner, rest, order } = await setup();
    for (const next of ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED']) {
      const res = await setStatus(owner, rest.id, order.id, next);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(next);
    }
    // done is terminal
    const res = await setStatus(owner, rest.id, order.id, 'CANCELLED');
    expect(res.status).toBe(400);
  });

  it('rejects skipping steps (PREPARING -> OUT_FOR_DELIVERY)', async () => {
    const { owner, rest, order } = await setup();
    await setStatus(owner, rest.id, order.id, 'CONFIRMED');
    await setStatus(owner, rest.id, order.id, 'PREPARING');
    const res = await setStatus(owner, rest.id, order.id, 'OUT_FOR_DELIVERY');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ORDER_STATUS_INVALID');
  });

  it('stores the courier with digits-only phone and validates the format', async () => {
    const { owner, rest, order } = await setup();
    const bad = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/courier`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      // passes the loose DTO shape (8 chars) but has only 7 digits
      .send({ phone: '0100 555' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('COURIER_PHONE_INVALID');

    const ok = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/courier`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'كابتن سيد', phone: '+20 100 555 6677' });
    expect(ok.status).toBe(200);
    expect(ok.body.courierName).toBe('كابتن سيد');
    expect(ok.body.courierPhone).toBe('201005556677');
  });

  it('public lookup hides the courier until OUT_FOR_DELIVERY, and after completion', async () => {
    const { owner, rest, order } = await setup();
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/courier`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'كابتن سيد', phone: '01005556677' });

    // still NEW: courier hidden even though it is set
    let res = await lookup(rest.slug, order.orderNumber);
    expect(res.status).toBe(200);
    expect(res.body.courierPhone).toBeNull();
    expect(res.body.courierName).toBeNull();

    for (const next of ['CONFIRMED', 'PREPARING', 'READY']) {
      await setStatus(owner, rest.id, order.id, next);
      res = await lookup(rest.slug, order.orderNumber);
      expect(res.body.courierPhone).toBeNull();
    }

    await setStatus(owner, rest.id, order.id, 'OUT_FOR_DELIVERY');
    res = await lookup(rest.slug, order.orderNumber);
    expect(res.body.status).toBe('OUT_FOR_DELIVERY');
    expect(res.body.courierPhone).toBe('01005556677');
    expect(res.body.courierName).toBe('كابتن سيد');

    await setStatus(owner, rest.id, order.id, 'COMPLETED');
    res = await lookup(rest.slug, order.orderNumber);
    expect(res.body.courierPhone).toBeNull();
  });
});
