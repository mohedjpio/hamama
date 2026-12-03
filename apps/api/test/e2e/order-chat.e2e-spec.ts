import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The per-order chat: customer (token only), assigned courier, and staff.
 * Real Postgres, real HTTP.
 */
describe('Order chat (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Chat Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
    const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
    const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
    return { owner, rest, cashier, kitchen, c1, c2 };
  }

  const order = (restaurantId: string, n: number, over: Record<string, unknown> = {}) =>
    t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'DELIVERY', status: 'READY', customerName: 'Mona Adel',
        customerPhone: '01099887766', customerAddress: '12 Nasr St', subtotal: 100, total: 100, currency: 'EGP',
        chatToken: `tok-${n}-${Math.random().toString(36).slice(2)}`, ...over,
      } as never,
    });

  it('carries messages between the customer, the courier and staff, and keeps history across reassignment', async () => {
    const { owner, rest, cashier, kitchen, c1, c2 } = await setup();
    const o = await order(rest.id, 1, { courierUserId: c1.userId });
    const token = (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).chatToken!;

    // the customer opens the thread with only the token
    const thread = await t.http.get(`/api/v1/public/order-chat/${token}`).expect(200);
    expect(thread.body.open).toBe(true);
    expect(thread.body.courier.name).toBeTruthy();
    expect(thread.body.courier.phone).toBeNull();            // opt-in is off by default
    await t.http.post(`/api/v1/public/order-chat/${token}`).send({ text: 'I am at the door' }).expect(201);

    // the courier sees it on his own order and answers
    const seen = await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/chat`).set('Authorization', bearer(c1)).expect(200);
    expect(seen.body.messages.map((m: { side: string }) => m.side)).toEqual(['CUSTOMER']);
    await t.http.post(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/chat`).set('Authorization', bearer(c1)).send({ text: 'Coming down' }).expect(201);

    // staff read and write; the kitchen is refused
    await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat`).set('Authorization', bearer(kitchen)).expect(403);
    const staffThread = await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat`).set('Authorization', bearer(cashier)).expect(200);
    expect(staffThread.body.messages.length).toBe(2);
    expect(staffThread.body.customerName).toBe('Mona');
    await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat`).set('Authorization', bearer(cashier)).send({ text: 'Two minutes please' }).expect(201);

    // links never travel as links
    const stripped = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat`)
      .set('Authorization', bearer(owner)).send({ text: 'see http://evil.example/x and <b>this</b>' }).expect(201);
    expect(stripped.body.body).not.toContain('http://');
    expect(stripped.body.body).not.toContain('<');

    // reassignment keeps the history and the new courier reads it
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${o.id}/courier-assignment`)
      .set('Authorization', bearer(cashier)).send({ courierUserId: c2.userId }).expect(200);
    const c2Thread = await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/chat`).set('Authorization', bearer(c2)).expect(200);
    expect(c2Thread.body.messages.length).toBe(4);
    // and the old courier is out at once
    await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/chat`).set('Authorization', bearer(c1)).expect(404);

    // another courier's order, and another order's token, are not reachable
    const other = await order(rest.id, 2, { courierUserId: c1.userId });
    await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders/${other.id}/chat`).set('Authorization', bearer(c2)).expect(404);
    const otherToken = (await t.prisma.order.findUniqueOrThrow({ where: { id: other.id } })).chatToken!;
    const otherThread = await t.http.get(`/api/v1/public/order-chat/${otherToken}`).expect(200);
    expect(otherThread.body.messages).toEqual([]);
  });

  it('applies the abuse limits and lets staff hide a message and mute a side', async () => {
    const { owner, rest, cashier, c1 } = await setup();
    const o = await order(rest.id, 1, { courierUserId: c1.userId });
    const token = (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).chatToken!;
    const post = () => t.http.post(`/api/v1/public/order-chat/${token}`).send({ text: 'hello' });

    await post().expect(201);
    // one message per two seconds per sender
    const fast = await post().expect(400);
    expect(fast.body.code).toBe('CHAT_TOO_FAST');
    // 500 characters is the ceiling
    await t.http.post(`/api/v1/public/order-chat/${token}`).send({ text: 'x'.repeat(501) }).expect(400);

    // staff can hide a message; the customer no longer sees it
    const msg = await t.prisma.orderChatMessage.findFirstOrThrow({ where: { orderId: o.id } });
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat/${msg.id}/hide`)
      .set('Authorization', bearer(cashier)).expect(200);
    const afterHide = await t.http.get(`/api/v1/public/order-chat/${token}`).expect(200);
    expect(afterHide.body.messages).toEqual([]);
    const row = await t.prisma.orderChatMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(row.hiddenAt).toBeTruthy();

    // muting the customer stops her from posting; the courier still can
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat/mute`)
      .set('Authorization', bearer(cashier)).send({ side: 'CUSTOMER', muted: true }).expect(403);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat/mute`)
      .set('Authorization', bearer(owner)).send({ side: 'CUSTOMER', muted: true }).expect(200);
    await sleep(2100);
    const muted = await post().expect(400);
    expect(muted.body.code).toBe('CHAT_MUTED');
    await t.http.post(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/chat`)
      .set('Authorization', bearer(c1)).send({ text: 'still here' }).expect(201);
  });

  it('closes to the customer and the courier once the order is finished, and stays readable for staff', async () => {
    const { owner, rest, cashier, c1 } = await setup();
    const o = await order(rest.id, 1, { courierUserId: c1.userId, status: 'OUT_FOR_DELIVERY' });
    const token = (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).chatToken!;
    await t.http.post(`/api/v1/public/order-chat/${token}`).send({ text: 'on my way' }).expect(201);

    // the courier delivers; the thread closes behind him
    await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/status`)
      .set('Authorization', bearer(c1)).send({ status: 'COMPLETED', collectedMethod: 'CASH' }).expect(200);

    await t.http.get(`/api/v1/public/order-chat/${token}`).expect(404);
    await t.http.post(`/api/v1/public/order-chat/${token}`).send({ text: 'hi' }).expect(404);
    await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders/${o.id}/chat`).set('Authorization', bearer(c1)).expect(404);
    const staff = await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat`).set('Authorization', bearer(cashier)).expect(200);
    expect(staff.body.open).toBe(false);
    expect(staff.body.messages.length).toBe(1);
    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${o.id}/chat`)
      .set('Authorization', bearer(owner)).send({ text: 'thanks' }).expect(400);
    expect(closed.body.code).toBe('CHAT_CLOSED');
  });

  it('shows the customer the courier number only after he turns sharing on himself', async () => {
    const { owner, rest, cashier, c1, c2 } = await setup();
    const o = await order(rest.id, 1, { courierUserId: c1.userId });
    const token = (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).chatToken!;

    // nothing set yet: the thread has his name and no number
    const before = await t.http.get(`/api/v1/public/order-chat/${token}`).expect(200);
    expect(before.body.courier.phone).toBeNull();

    // he saves his own number but keeps sharing off
    const saved = await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c1)).send({ phone: '01005556677' }).expect(200);
    expect(saved.body).toMatchObject({ phone: '01005556677', sharePhone: false });
    expect((await t.http.get(`/api/v1/public/order-chat/${token}`).expect(200)).body.courier.phone).toBeNull();

    // he turns sharing on: the customer now gets his own number
    await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c1)).send({ sharePhone: true }).expect(200);
    const shared = await t.http.get(`/api/v1/public/order-chat/${token}`).expect(200);
    expect(shared.body.courier.phone).toBe('01005556677');

    // turning it back off hides it again
    await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c1)).send({ sharePhone: false }).expect(200);
    expect((await t.http.get(`/api/v1/public/order-chat/${token}`).expect(200)).body.courier.phone).toBeNull();

    // the owner and the cashier are not couriers: this door is shut to them
    for (const who of [owner, cashier]) {
      const r = await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
        .set('Authorization', bearer(who)).send({ phone: '01000000000', sharePhone: true });
      expect(r.status).toBe(403);
    }
    // another courier writes only his own row
    await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c2)).send({ phone: '01007778888', sharePhone: true }).expect(200);
    const still = await t.http.get(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c1)).expect(200);
    expect(still.body).toMatchObject({ phone: '01005556677', sharePhone: false });

    // a malformed number is refused, and an empty one clears the field
    await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c1)).send({ phone: 'abc' }).expect(400);
    const cleared = await t.http.patch(`/api/v1/restaurants/${rest.id}/courier/profile`)
      .set('Authorization', bearer(c1)).send({ phone: '' }).expect(200);
    expect(cleared.body.phone).toBeNull();
  });
});
