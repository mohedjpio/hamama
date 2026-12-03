import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Customer self-cancel: allowed only while the order is NEW (restaurant has
 * not accepted it) and no money moved. PENDING online payments are refused
 * because the checkout may still complete; PAID needs the restaurant.
 */
describe('Customer cancel (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@cancel.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Cancel Bistro');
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

  const cancel = (slug: string, orderNumber: number, phone = '+2010 1111 2222') =>
    t.http.post(`/api/v1/public/menus/${slug}/orders/${orderNumber}/cancel`).send({ customerPhone: phone });

  it('cancels a fresh unpaid order and the lookup reflects it', async () => {
    const { rest, order } = await setup();
    const res = await cancel(rest.slug, order.orderNumber);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('CANCELLED');

    const lookup = await t.http.get(
      `/api/v1/public/menus/${rest.slug}/orders/${order.orderNumber}?phone=${encodeURIComponent('+2010 1111 2222')}`,
    );
    expect(lookup.body.status).toBe('CANCELLED');

    // cancelling again is refused: CANCELLED is not NEW
    const again = await cancel(rest.slug, order.orderNumber);
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('does not reveal existence: wrong phone gets the same 404 as a wrong number', async () => {
    const { rest, order } = await setup();
    const wrongPhone = await cancel(rest.slug, order.orderNumber, '+2011 9999 8888');
    expect(wrongPhone.status).toBe(404);
    const wrongNumber = await cancel(rest.slug, order.orderNumber + 99);
    expect(wrongNumber.status).toBe(404);
    expect(wrongNumber.body.code).toBe(wrongPhone.body.code);
  });

  it('refuses once the restaurant confirmed the order', async () => {
    const { owner, rest, order } = await setup();
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: 'CONFIRMED' });
    const res = await cancel(rest.slug, order.orderNumber);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('refuses when a payment attempt is pending', async () => {
    const { rest, order } = await setup();
    await t.prisma.order.update({
      where: { id: order.id },
      data: { paymentMethod: 'ONLINE', paymentStatus: 'PENDING', paymentIntentionId: 'int_test' },
    });
    const res = await cancel(rest.slug, order.orderNumber);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ORDER_PAYMENT_PENDING');
  });

  it('refuses a paid order: after payment it is the restaurant call', async () => {
    const { rest, order } = await setup();
    await t.prisma.order.update({
      where: { id: order.id },
      data: { paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: new Date() },
    });
    const res = await cancel(rest.slug, order.orderNumber);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ORDER_ALREADY_PAID');
    const still = await t.prisma.order.findUnique({ where: { id: order.id } });
    expect(still?.status).toBe('NEW');
  });
});
