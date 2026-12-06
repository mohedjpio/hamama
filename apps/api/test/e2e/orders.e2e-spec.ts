import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Customer ordering: public placement with server-side pricing, abuse limits,
 * customer status lookup, and the owner's order flow. All placements go over
 * HTTP; menu content is seeded directly for speed.
 */
describe('Customer orders (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Order Bistro');

    const menu = await t.prisma.menu.create({
      data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' },
    });
    const cat = await t.prisma.category.create({
      data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' },
    });
    // A: plain product, base 50
    const plain = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Fries', basePrice: 50 },
    });
    // B: variants S 50 / L 80 + optional extras rice +15, drink +10 (0..2)
    const varied = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Kebab', basePrice: 50 },
    });
    const varS = await t.prisma.productVariant.create({
      data: { restaurantId: rest.id, productId: varied.id, name: 'S', price: 50 },
    });
    const varL = await t.prisma.productVariant.create({
      data: { restaurantId: rest.id, productId: varied.id, name: 'L', price: 80 },
    });
    const extras = await t.prisma.modifierGroup.create({
      data: { restaurantId: rest.id, name: 'Extras', minSelections: 0, maxSelections: 2 },
    });
    const rice = await t.prisma.modifierOption.create({
      data: { restaurantId: rest.id, groupId: extras.id, name: 'Rice', priceAdjustment: 15 },
    });
    const drink = await t.prisma.modifierOption.create({
      data: { restaurantId: rest.id, groupId: extras.id, name: 'Drink', priceAdjustment: 10 },
    });
    await t.prisma.productModifierGroup.create({
      data: { restaurantId: rest.id, productId: varied.id, modifierGroupId: extras.id },
    });
    // C: required sauce group (exactly 1)
    const sauced = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Wings', basePrice: 90 },
    });
    const sauces = await t.prisma.modifierGroup.create({
      data: { restaurantId: rest.id, name: 'Sauce', minSelections: 1, maxSelections: 1 },
    });
    const garlic = await t.prisma.modifierOption.create({
      data: { restaurantId: rest.id, groupId: sauces.id, name: 'Garlic', priceAdjustment: 0 },
    });
    await t.prisma.productModifierGroup.create({
      data: { restaurantId: rest.id, productId: sauced.id, modifierGroupId: sauces.id },
    });

    return { owner, rest, plain, varied, varS, varL, rice, drink, sauced, garlic };
  }

  const base = {
    type: 'DELIVERY',
    customerName: 'Ahmed Hassan',
    customerPhone: '+2010 1111 2222',
    customerAddress: '15 Nile St, Dokki',
    customerNotes: '3rd floor',
  };
  const postOrder = (slug: string, body: object) =>
    t.http.post(`/api/v1/public/menus/${slug}/orders`).send(body);

  it('places an order with server-side pricing and sequential numbers', async () => {
    const { rest, plain, varied, varL, rice, drink } = await setup();
    // L (80) + rice (15) + drink (10) = 105 x2 = 210; plain 50 x1 = 50; total 260
    const res = await postOrder(rest.slug, {
      ...base,
      items: [
        { productId: varied.id, variantId: varL.id, modifierOptionIds: [rice.id, drink.id], quantity: 2 },
        { productId: plain.id, quantity: 1 },
      ],
    }).expect(201);
    expect(res.body).toMatchObject({ orderNumber: 1, total: '260', currency: 'EGP' });

    const second = await postOrder(rest.slug, {
      ...base, type: 'PICKUP', customerAddress: undefined,
      items: [{ productId: plain.id, quantity: 1 }],
    }).expect(201);
    expect(second.body.orderNumber).toBe(2);

    const stored = await t.prisma.order.findFirst({ where: { orderNumber: 1 }, include: { items: true } });
    expect(stored?.customerPhone).toBe('201011112222'); // normalized digits-only
    expect(stored?.items[0]).toMatchObject({
      productName: 'Kebab', variantName: 'L', quantity: 2,
      unitPrice: expect.anything(), lineTotal: expect.anything(),
    });
    expect(String(stored?.items[0].unitPrice)).toBe('105');
    expect(stored?.items[0].modifiers).toEqual([
      { group: 'Extras', option: 'Rice', priceAdjustment: '15' },
      { group: 'Extras', option: 'Drink', priceAdjustment: '10' },
    ]);
    const evt = await t.prisma.menuEvent.count({ where: { type: 'order' } });
    expect(evt).toBe(2);
  });

  it('rejects invalid orders with specific errors', async () => {
    const { rest, plain, varied, varS, rice, sauced, garlic } = await setup();
    const item = { productId: plain.id, quantity: 1 };
    const expect400 = async (body: object, code: string) => {
      await t.rateLimit.resetAll();
      const res = await postOrder(rest.slug, body).expect(400);
      expect(res.body.code).toBe(code);
    };

    await expect400({ ...base, customerAddress: undefined, items: [item] }, 'ORDER_ADDRESS_REQUIRED');
    await expect400({ ...base, customerPhone: '1234567', items: [item] }, 'ORDER_PHONE_INVALID');
    await expect400({ ...base, items: [{ productId: '00000000-0000-4000-8000-000000000000', quantity: 1 }] }, 'ORDER_ITEM_UNAVAILABLE');
    await expect400({ ...base, items: [{ productId: varied.id, quantity: 1 }] }, 'ORDER_VARIANT_REQUIRED');
    await expect400({ ...base, items: [{ productId: plain.id, variantId: varS.id, quantity: 1 }] }, 'ORDER_VARIANT_INVALID');
    await expect400({ ...base, items: [{ productId: sauced.id, quantity: 1 }] }, 'ORDER_MODIFIER_SELECTION_INVALID');
    await expect400({ ...base, items: [{ productId: varied.id, variantId: varS.id, modifierOptionIds: [garlic.id], quantity: 1 }] }, 'ORDER_MODIFIER_INVALID');
    // price tampering: DTO has no price field and unknown fields are rejected
    await t.rateLimit.resetAll();
    await postOrder(rest.slug, { ...base, items: [{ ...item, price: 1 }], total: 1 }).expect(400);
    // quantity bounds
    await postOrder(rest.slug, { ...base, items: [{ productId: plain.id, quantity: 0 }] }).expect(400);
    // required modifier satisfied works
    await t.rateLimit.resetAll();
    await postOrder(rest.slug, {
      ...base, items: [{ productId: sauced.id, modifierOptionIds: [garlic.id], quantity: 1 }],
    }).expect(201);
    void rice;
  });

  it('per-phone cap: three open orders on one phone, the fourth is refused, another phone is untouched', async () => {
    const { rest, plain } = await setup();
    const item = { productId: plain.id, quantity: 1 };
    for (let i = 0; i < 3; i++) {
      await postOrder(rest.slug, { ...base, items: [item] }).expect(201);
    }
    const capped = await postOrder(rest.slug, { ...base, items: [item] }).expect(429);
    expect(capped.body.code).toBe('RATE_LIMITED');
    await postOrder(rest.slug, { ...base, customerPhone: '01099998888', items: [item] }).expect(201);
  });

  it('per-restaurant IP ceiling: it trips at its own threshold and logs cap, key, count, restaurant and route', async () => {
    const { rest, plain } = await setup();
    const item = { productId: plain.id, quantity: 1 };
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      process.env.ORDER_IP_RESTAURANT_LIMIT_OVERRIDE = '2';
      await postOrder(rest.slug, { ...base, items: [item] }).expect(201);
      await postOrder(rest.slug, { ...base, customerPhone: '01099990001', items: [item] }).expect(201);
      const third = await postOrder(rest.slug, { ...base, customerPhone: '01099990002', items: [item] }).expect(429);
      expect(third.body.code).toBe('RATE_LIMITED');
      const line = warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes('order_rate_cap_tripped'));
      expect(line).toBeDefined();
      expect(JSON.parse(line!)).toMatchObject({
        event: 'order_rate_cap_tripped',
        cap: 'ip_restaurant',
        count: 3,
        limit: 2,
        restaurantId: rest.id,
        route: 'POST /public/menus/:slug/orders',
      });
    } finally {
      delete process.env.ORDER_IP_RESTAURANT_LIMIT_OVERRIDE;
      warn.mockRestore();
    }
  });

  it('platform backstop: one IP across restaurants trips its own cap, not the per-restaurant one', async () => {
    const { rest, plain } = await setup();
    const item = { productId: plain.id, quantity: 1 };
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      process.env.ORDER_IP_PLATFORM_LIMIT_OVERRIDE = '1';
      await postOrder(rest.slug, { ...base, items: [item] }).expect(201);
      // a different phone and a different restaurant would still be refused:
      // the backstop counts the address across the platform
      const second = await postOrder(rest.slug, { ...base, customerPhone: '01099990003', items: [item] }).expect(429);
      expect(second.body.code).toBe('RATE_LIMITED');
      const line = warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes('order_rate_cap_tripped'));
      expect(JSON.parse(line!)).toMatchObject({ cap: 'ip_platform', count: 2, limit: 1, restaurantId: rest.id });
    } finally {
      delete process.env.ORDER_IP_PLATFORM_LIMIT_OVERRIDE;
      warn.mockRestore();
    }
  });

  it('customer status lookup needs the right phone and stays minimal', async () => {
    const { rest, plain } = await setup();
    await postOrder(rest.slug, { ...base, items: [{ productId: plain.id, quantity: 1 }] }).expect(201);

    const ok = await t.http.get(`/api/v1/public/menus/${rest.slug}/orders/1`)
      .query({ phone: '2010 1111 2222' }).expect(200); // missing '+' still normalizes
    expect(ok.body).toMatchObject({ orderNumber: 1, status: 'NEW', total: '50' });
    expect(ok.body.customerAddress).toBeUndefined();
    expect(ok.body.customerNotes).toBeUndefined();
    expect(ok.body.customerName).toBeUndefined();

    await t.http.get(`/api/v1/public/menus/${rest.slug}/orders/1`)
      .query({ phone: '01000000000' }).expect(404);
    await t.http.get(`/api/v1/public/menus/${rest.slug}/orders/99`)
      .query({ phone: base.customerPhone }).expect(404);
  });

  it('owner lists orders and walks the status flow; outsiders denied', async () => {
    const { owner, rest, plain } = await setup();
    await postOrder(rest.slug, { ...base, items: [{ productId: plain.id, quantity: 2 }] }).expect(201);
    const auth = { Authorization: `Bearer ${owner.accessToken}` };

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set(auth).expect(200);
    expect(list.body).toHaveLength(1);
    const order = list.body[0];
    expect(order).toMatchObject({
      orderNumber: 1, status: 'NEW', customerName: 'Ahmed Hassan',
      customerPhone: '201011112222', customerAddress: '15 Nile St, Dokki',
    });
    expect(order.items[0]).toMatchObject({ productName: 'Fries', quantity: 2 });

    const step = async (status: string, expectCode = 200) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${order.id}/status`).set(auth).send({ status }).expect(expectCode);
    await step('READY', 400); // cannot skip ahead
    await step('CONFIRMED');
    await step('PREPARING');
    await step('READY');
    await step('COMPLETED');
    await step('CANCELLED', 400); // terminal
    await step('NOPE', 400); // unknown status rejected by DTO

    // non-member cannot read or advance orders
    // non-member gets 404 (the restaurant's existence is not revealed)
    const outsider = await registerAndLogin(t.http, 'outsider@x.com', 'Out');
    await t.http.get(`/api/v1/restaurants/${rest.id}/orders`)
      .set('Authorization', `Bearer ${outsider.accessToken}`).expect(404);
    await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).expect(401);

    // cancellation path
    await postOrder(rest.slug, { ...base, customerPhone: '01055554444', items: [{ productId: plain.id, quantity: 1 }] });
    const list2 = await t.http.get(`/api/v1/restaurants/${rest.id}/orders?status=NEW`).set(auth).expect(200);
    const o2 = list2.body[0];
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${o2.id}/status`).set(auth).send({ status: 'CANCELLED' }).expect(200);
    const final = await t.http.get(`/api/v1/restaurants/${rest.id}/orders?status=CANCELLED`).set(auth).expect(200);
    expect(final.body.map((o: { id: string }) => o.id)).toContain(o2.id);
  });

  it('two concurrent orders get distinct numbers; a number taken mid-flight is retried, not failed', async () => {
    const { rest, plain } = await setup();
    const body = { ...base, items: [{ productId: plain.id, quantity: 1 }] };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // 1. two placements at the same moment
    const [a, b] = await Promise.all([postOrder(rest.slug, body), postOrder(rest.slug, body)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const numbers = [a.body.orderNumber as number, b.body.orderNumber as number].sort((x, y) => x - y);
    expect(numbers[1] - numbers[0]).toBe(1);
    expect(await t.prisma.order.count({ where: { restaurantId: rest.id } })).toBe(2);

    // 2. the number is taken by a transaction that has not committed yet: the
    // insert waits, loses the unique index, and the create retries with the next
    // number instead of failing the order.
    const taken = numbers[1] + 1;
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const holder = t.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.order.create({
        data: {
          restaurantId: rest.id, orderNumber: taken, type: 'DELIVERY', status: 'CONFIRMED',
          customerName: 'Holder', customerPhone: '01000000000', subtotal: 10, total: 10, currency: 'EGP',
        } as never,
      });
      await held;
    });
    await sleep(200);
    const pending = postOrder(rest.slug, body).then((r) => r);
    await sleep(400);
    release();
    await holder;
    const res = await pending;
    expect(res.status).toBe(201);
    expect(res.body.orderNumber).toBe(taken + 1);
    expect(await t.prisma.order.count({ where: { restaurantId: rest.id } })).toBe(4);
  });

  it('a suspended restaurant takes no new orders', async () => {
    const { rest, plain } = await setup();
    await t.prisma.subscription.updateMany({
      where: { restaurantId: rest.id }, data: { status: 'SUSPENDED' },
    });
    const res = await postOrder(rest.slug, { ...base, items: [{ productId: plain.id, quantity: 1 }] }).expect(404);
    expect(res.body.code).toBe('PUBLIC_MENU_NOT_FOUND');
    await t.http.get(`/api/v1/public/menus/${rest.slug}/orders/1`)
      .query({ phone: base.customerPhone }).expect(404);
  });
});
