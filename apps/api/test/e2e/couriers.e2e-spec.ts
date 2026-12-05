import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, makePlatformAdmin, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * Courier role, stage 1: seats and plan limit, assignment, and the guard rule
 * that a courier is never let in by an endpoint that names no role.
 * Real PostgreSQL, real HTTP.
 */
describe('Courier role and assignment (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Courier Bistro');
    await upgradeToPro(t.prisma, rest.id);
    return { owner, rest };
  }
  // Cashier and manager assignments go through the order edit password, like the app.
  const PW = 'gate-2026';
  const setPw = (restId: string, who: { accessToken: string }) =>
    t.http.put(`/api/v1/restaurants/${restId}/order-edit-password`).set('Authorization', bearer(who)).send({ password: PW });
  const order = (restaurantId: string, n: number, over: Record<string, unknown> = {}) =>
    t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'DELIVERY', status: 'READY', customerName: 'Mona', customerPhone: '01099887766',
        customerAddress: '12 Nasr St', subtotal: 100, total: 100, currency: 'EGP', ...over,
      } as never,
    });

  describe('seats and plan limit', () => {
    it('allows several couriers up to the plan limit, counting accounts and open invitations', async () => {
      const { owner, rest } = await setup(); // test pro plan: maxCouriers = 2
      const invite = (email: string, role = 'COURIER') =>
        t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', bearer(owner)).send({ email, role });
      await invite('c1@shop.com').expect(201);
      await invite('c2@shop.com').expect(201);
      const third = await invite('c3@shop.com').expect(403);
      expect(third.body.code).toBe('COURIER_LIMIT_REACHED');
      // an accepted courier (account) counts the same as a pending invite
      await t.prisma.staffInvite.deleteMany({ where: { restaurantId: rest.id } });
      await addStaff(t, rest.id, 'COURIER', 'k1@shop.com');
      await addStaff(t, rest.id, 'COURIER', 'k2@shop.com');
      await invite('c4@shop.com').expect(403);
      // the one-account-per-role rule still holds for the other staff roles
      await invite('m1@shop.com', 'MANAGER').expect(201);
      expect((await invite('m2@shop.com', 'MANAGER').expect(409)).body.code).toBe('STAFF_ROLE_TAKEN');
    });

    it('a plan with no courier room refuses invitations', async () => {
      const { owner, rest } = await setup();
      await t.prisma.plan.update({ where: { code: 'pro' }, data: { maxCouriers: 0 } });
      const res = await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'c@shop.com', role: 'COURIER' }).expect(403);
      expect(res.body.code).toBe('COURIER_LIMIT_REACHED');
    });
  });

  describe('assignment', () => {
    it('cashier lists couriers and assigns, reassigns and unassigns on open delivery orders', async () => {
      const { owner, rest } = await setup();
      const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
      const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
      const o = await order(rest.id, 1);
      await setPw(rest.id, owner).expect(200);

      const list = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers`).set('Authorization', bearer(cashier)).expect(200);
      expect(list.body.map((c: { userId: string }) => c.userId).sort()).toEqual([c1.userId, c2.userId].sort());

      const url = `/api/v1/restaurants/${rest.id}/orders/${o.id}/courier-assignment`;
      const a = await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: c1.userId, editPassword: PW }).expect(200);
      expect(a.body.courierUserId).toBe(c1.userId);
      expect(a.body.courierAssignedAt).toBeTruthy();
      const b = await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: c2.userId, editPassword: PW }).expect(200);
      expect(b.body.courierUserId).toBe(c2.userId);
      const c = await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: null, editPassword: PW }).expect(200);
      expect(c.body.courierUserId).toBeNull();
      expect(c.body.courierAssignedAt).toBeNull();
    });

    it('enforces the plan cap on assignment too, not only on the invitation', async () => {
      const { owner, rest } = await setup(); // test pro plan: maxCouriers = 2
      const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
      const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
      const c3 = await addStaff(t, rest.id, 'COURIER', 'c3@shop.com'); // over the cap, e.g. after a downgrade
      const url = `/api/v1/restaurants/${rest.id}/orders/${(await order(rest.id, 1)).id}/courier-assignment`;
      await setPw(rest.id, owner).expect(200);

      await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: c1.userId, editPassword: PW }).expect(200);
      await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: c2.userId, editPassword: PW }).expect(200);
      const over = await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: c3.userId, editPassword: PW }).expect(403);
      expect(over.body.code).toBe('COURIER_LIMIT_REACHED');

      // a plan with no courier room cannot put anyone to work either
      await t.prisma.plan.update({ where: { code: 'pro' }, data: { maxCouriers: 0 } });
      const none = await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: c1.userId, editPassword: PW }).expect(403);
      expect(none.body.code).toBe('COURIER_LIMIT_REACHED');
      // unassigning is never blocked by the cap
      await t.http.patch(url).set('Authorization', bearer(cashier)).send({ courierUserId: null, editPassword: PW }).expect(200);
    });

    it('rejects non-couriers, other restaurants, pickup orders and closed orders', async () => {
      const { owner, rest } = await setup();
      const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
      const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
      const mine = await addStaff(t, rest.id, 'COURIER', 'mine@shop.com');
      const otherRest = await createRestaurant(t.http, (await registerAndLogin(t.http, 'o2@shop.com', 'O2')).accessToken, 'Other Bistro');
      await upgradeToPro(t.prisma, otherRest.id);
      const theirs = await addStaff(t, otherRest.id, 'COURIER', 'theirs@shop.com');
      const base = `/api/v1/restaurants/${rest.id}/orders`;
      const assign = (id: string, courierUserId: string | null, who = owner) =>
        t.http.patch(`${base}/${id}/courier-assignment`).set('Authorization', bearer(who)).send({ courierUserId });

      const o = await order(rest.id, 1);
      expect((await assign(o.id, kitchen.userId).expect(400)).body.code).toBe('COURIER_INVALID');
      expect((await assign(o.id, owner.userId).expect(400)).body.code).toBe('COURIER_INVALID');
      expect((await assign(o.id, theirs.userId).expect(400)).body.code).toBe('COURIER_INVALID');
      const pickup = await order(rest.id, 2, { type: 'PICKUP' });
      expect((await assign(pickup.id, mine.userId).expect(409)).body.code).toBe('ORDER_NOT_ASSIGNABLE');
      for (const [n, status] of [[3, 'COMPLETED'], [4, 'CANCELLED']] as const) {
        const done = await order(rest.id, n, { status });
        expect((await assign(done.id, mine.userId).expect(409)).body.code).toBe('ORDER_NOT_ASSIGNABLE');
      }
      // kitchen and the courier himself cannot assign
      await assign(o.id, mine.userId, kitchen).expect(403);
      await assign(o.id, mine.userId, mine as never).expect(403);
      // an order of another restaurant is not reachable through this one
      const foreign = await order(otherRest.id, 1);
      await assign(foreign.id, mine.userId).expect(404);
    });
  });

  describe('a courier is only let in where an endpoint names COURIER', () => {
    it('gets 403 on staff, builder and order endpoints, including ones that name no role', async () => {
      const { rest } = await setup();
      const courier = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const o = await order(rest.id, 1, { courierUserId: courier.userId });
      const h = { Authorization: bearer(courier) };
      const r = `/api/v1/restaurants/${rest.id}`;
      const gets = [`${r}/orders`, `${r}/orders/${o.id}`, `${r}/couriers`, `${r}/staff`, `${r}/menus`, `${r}/qr`, `${r}/orders/stream`];
      for (const path of gets) {
        const res = await t.http.get(path).set(h);
        expect([path, res.status]).toEqual([path, 403]);
      }
      expect((await t.http.patch(`${r}/orders/${o.id}/status`).set(h).send({ status: 'COMPLETED' })).status).toBe(403);
      expect((await t.http.patch(`${r}/orders/${o.id}/courier`).set(h).send({ name: 'X' })).status).toBe(403);
      expect((await t.http.post(`${r}/staff/invites`).set(h).send({ email: 'x@x.com', role: 'COURIER' })).status).toBe(403);
      // control: the same restaurant's cashier can read orders
      const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
      await t.http.get(`${r}/orders`).set('Authorization', bearer(cashier)).expect(200);
    });
  });

  describe('how the cash was collected', () => {
    it('needs a method to deliver a cash order, records it with the courier, and refuses one on an online order', async () => {
      const { rest } = await setup();
      const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
      const courier = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const cash = await order(rest.id, 1, { courierUserId: courier.userId, status: 'OUT_FOR_DELIVERY' });
      const online = await order(rest.id, 2, { courierUserId: courier.userId, status: 'OUT_FOR_DELIVERY', paymentMethod: 'ONLINE', paymentStatus: 'PAID' });
      const deliver = (id: string, body: Record<string, unknown>) =>
        t.http.patch(`/api/v1/restaurants/${rest.id}/courier/orders/${id}/status`).set('Authorization', bearer(courier)).send(body);

      // a cash delivery without a method is refused
      const missing = await deliver(cash.id, { status: 'COMPLETED' }).expect(400);
      expect(missing.body.code).toBe('COLLECTED_METHOD_REQUIRED');
      // a method outside the four is refused by validation
      await deliver(cash.id, { status: 'COMPLETED', collectedMethod: 'BITCOIN' }).expect(400);
      // the real thing: recorded with him, and the payment state is untouched
      const done = await deliver(cash.id, { status: 'COMPLETED', collectedMethod: 'INSTAPAY' }).expect(200);
      expect(done.body.status).toBe('COMPLETED');
      const stored = await t.prisma.order.findUniqueOrThrow({ where: { id: cash.id } });
      expect(stored.collectedMethod).toBe('INSTAPAY');
      expect(stored.collectedByUserId).toBe(courier.userId);
      expect(stored.collectedAt).toBeTruthy();
      expect(stored.paymentStatus).toBe('UNPAID');
      expect(stored.paymentMethod).toBe('CASH');

      // an online-paid order has nothing to collect: the method is refused, delivering without it is fine
      const wrong = await deliver(online.id, { status: 'COMPLETED', collectedMethod: 'CASH' }).expect(400);
      expect(wrong.body.code).toBe('COLLECTED_METHOD_NOT_ALLOWED');
      await deliver(online.id, { status: 'COMPLETED' }).expect(200);
      const paid = await t.prisma.order.findUniqueOrThrow({ where: { id: online.id } });
      expect(paid.collectedMethod).toBeNull();
      expect(paid.paymentStatus).toBe('PAID');

      // staff may record it too, on the cash order they hand over themselves
      const walkIn = await order(rest.id, 3, { status: 'OUT_FOR_DELIVERY' });
      const byStaff = await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${walkIn.id}/status`)
        .set('Authorization', bearer(cashier)).send({ status: 'COMPLETED', collectedMethod: 'CARD' }).expect(200);
      expect(byStaff.body.collectedMethod).toBe('CARD');
      const staffRow = await t.prisma.order.findUniqueOrThrow({ where: { id: walkIn.id } });
      expect(staffRow.collectedByUserId).toBe(cashier.userId);
      // and staff completing without a method is still allowed
      const plain = await order(rest.id, 4, { status: 'OUT_FOR_DELIVERY' });
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${plain.id}/status`)
        .set('Authorization', bearer(cashier)).send({ status: 'COMPLETED' }).expect(200);
    });
  });

  describe('his photo', () => {
    // A real PNG header is enough for the sniffer; the driver writes the bytes as-is.
    const png = Buffer.concat([
      Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'),
      Buffer.alloc(64, 7),
    ]);
    const upload = (token: string, restaurantId: string, file: Buffer, name = 'me.png', type = 'image/png') =>
      t.http.post(`/api/v1/restaurants/${restaurantId}/courier/photo`)
        .set('Authorization', `Bearer ${token}`)
        .attach('file', file, { filename: name, contentType: type });

    it('he uploads his own photo and it reaches the dashboard list, the report and the customer', async () => {
      const { owner, rest } = await setup();
      const courier = await addStaff(t, rest.id, 'COURIER', 'photo@shop.com');

      const up = await upload(courier.accessToken, rest.id, png).expect(201);
      expect(up.body.photoUrl).toMatch(/^\/uploads\//);

      // his own profile carries it
      const profile = await t.http.get(`/api/v1/restaurants/${rest.id}/courier/profile`)
        .set('Authorization', bearer(courier)).expect(200);
      expect(profile.body.photoUrl).toBe(up.body.photoUrl);

      // the cashier's courier list carries it
      const list = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers`)
        .set('Authorization', bearer(owner)).expect(200);
      expect(list.body.find((c: { userId: string }) => c.userId === courier.userId).photoUrl).toBe(up.body.photoUrl);

      // the manager's day report carries it
      const summary = await t.http.get(`/api/v1/restaurants/${rest.id}/couriers/summary`)
        .set('Authorization', bearer(owner)).expect(200);
      expect(summary.body.couriers.find((c: { userId: string }) => c.userId === courier.userId).photoUrl).toBe(up.body.photoUrl);

      // the customer sees it while the order is on the way
      const o = await order(rest.id, 9, { courierUserId: courier.userId, status: 'OUT_FOR_DELIVERY', chatToken: 'tok-photo-1' });
      const slug = (await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } })).slug;
      await t.prisma.menu.create({
        data: { restaurantId: rest.id, name: 'Menu', status: 'PUBLISHED', publishedAt: new Date() } as never,
      });
      const tracking = await t.http.get(`/api/v1/public/menus/${slug}/orders/${o.orderNumber}?phone=01099887766`).expect(200);
      expect(tracking.body.courierPhotoUrl).toBe(up.body.photoUrl);
      const chat = await t.http.get(`/api/v1/public/order-chat/${o.chatToken}`).expect(200);
      expect(chat.body.courier.photoUrl).toBe(up.body.photoUrl);

      // removing it clears both the row and the file reference
      await t.http.delete(`/api/v1/restaurants/${rest.id}/courier/photo`)
        .set('Authorization', bearer(courier)).expect(200);
      const after = await t.prisma.restaurantMember.findUniqueOrThrow({
        where: { restaurantId_userId: { restaurantId: rest.id, userId: courier.userId } },
      });
      expect(after.photoUrl).toBeNull();
    });

    it('refuses a file that is not an image, one over 2 MB, and anyone who is not him', async () => {
      const { owner, rest } = await setup();
      const c1 = await addStaff(t, rest.id, 'COURIER', 'p1@shop.com');
      const c2 = await addStaff(t, rest.id, 'COURIER', 'p2@shop.com');

      // a text file renamed .png: the header is what counts
      const bad = await upload(c1.accessToken, rest.id, Buffer.from('not an image at all, just text'), 'me.png').expect(400);
      expect(bad.body.code).toBe('PHOTO_TYPE_INVALID');

      // 2 MB + 1 byte, with a real PNG header: the parser stops it before the controller
      const big = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024, 1)]);
      const tooBig = await upload(c1.accessToken, rest.id, big);
      expect([400, 413]).toContain(tooBig.status);
      const stillNull = await t.prisma.restaurantMember.findUniqueOrThrow({
        where: { restaurantId_userId: { restaurantId: rest.id, userId: c1.userId } },
      });
      expect(stillNull.photoUrl).toBeNull();

      // the owner and a cashier cannot write someone else's face
      await upload(owner.accessToken, rest.id, png).expect(403);
      // and one courier's upload only ever lands on his own row
      await upload(c2.accessToken, rest.id, png).expect(201);
      const rows = await t.prisma.restaurantMember.findMany({ where: { restaurantId: rest.id, role: 'COURIER' } });
      const first = rows.find((r) => r.userId === c1.userId);
      const second = rows.find((r) => r.userId === c2.userId);
      expect(first?.photoUrl).toBeNull();
      expect(second?.photoUrl).toMatch(/^\/uploads\//);

      // another restaurant's courier cannot reach this one's door at all
      const otherOwner = await registerAndLogin(t.http, 'other-owner@shop.com', 'Owner');
      const otherRest = await createRestaurant(t.http, otherOwner.accessToken, 'Other Bistro');
      const stranger = await addStaff(t, otherRest.id, 'COURIER', 'x@shop.com');
      await upload(stranger.accessToken, rest.id, png).expect(404);
    });
  });

  describe('the courier view', () => {
    it('shows him only his own assigned orders, with no prices and no phone outside his working window', async () => {
      const { rest } = await setup();
      const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
      const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
      const mine = await order(rest.id, 1, { courierUserId: c1.userId, customerName: 'Mona Adel' });
      await t.prisma.orderItem.create({
        data: { orderId: mine.id, productName: 'Koshari', unitPrice: 50, quantity: 2, lineTotal: 100 },
      });
      await order(rest.id, 2, { courierUserId: c2.userId });
      await order(rest.id, 3);
      await order(rest.id, 4, { type: 'PICKUP', customerAddress: null });
      const done = await order(rest.id, 5, { courierUserId: c1.userId, status: 'COMPLETED' });
      const cancelled = await order(rest.id, 6, { courierUserId: c1.userId, status: 'CANCELLED' });
      const online = await order(rest.id, 7, { courierUserId: c1.userId, paymentMethod: 'ONLINE', paymentStatus: 'PAID' });

      const board = await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders`).set('Authorization', bearer(c1)).expect(200);
      const ids = board.body.map((o: { id: string }) => o.id).sort();
      expect(ids).toEqual([mine.id, done.id, cancelled.id, online.id].sort());

      const row = board.body.find((o: { id: string }) => o.id === mine.id);
      expect(row.customerFirstName).toBe('Mona');
      expect(row.customerPhone).toBe('01099887766');
      expect(row.customerName).toBeUndefined();
      expect(row.amountToCollect).toBe('100');
      expect(JSON.stringify(row.items)).not.toMatch(/unitPrice|lineTotal|subtotal/);
      expect(row.items[0]).toMatchObject({ productName: 'Koshari', quantity: 2 });

      const finished = board.body.find((o: { id: string }) => o.id === done.id);
      expect(finished.customerPhone).toBeNull();
      const voided = board.body.find((o: { id: string }) => o.id === cancelled.id);
      expect(voided.customerPhone).toBeNull();
      const paid = board.body.find((o: { id: string }) => o.id === online.id);
      expect(paid.amountToCollect).toBeNull();
      expect(paid.paid).toBe(true);

      await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders`).set('Authorization', bearer(cashier)).expect(403);
      const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'kit@shop.com');
      await t.http.get(`/api/v1/restaurants/${rest.id}/courier/orders`).set('Authorization', bearer(kitchen)).expect(403);
    });

    it('moves only his own order from READY to OUT_FOR_DELIVERY to COMPLETED, and never cancels', async () => {
      const { rest } = await setup();
      const c1 = await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const c2 = await addStaff(t, rest.id, 'COURIER', 'c2@shop.com');
      const mine = await order(rest.id, 1, { courierUserId: c1.userId });
      const theirs = await order(rest.id, 2, { courierUserId: c2.userId });
      const early = await order(rest.id, 3, { courierUserId: c1.userId, status: 'PREPARING' });
      const post = (id: string, status: string, extra: Record<string, unknown> = {}) =>
        t.http.patch(`/api/v1/restaurants/${rest.id}/courier/orders/${id}/status`).set('Authorization', bearer(c1)).send({ status, ...extra });

      await post(mine.id, 'COMPLETED').expect(400);
      await post(mine.id, 'CANCELLED').expect(400);
      await post(theirs.id, 'OUT_FOR_DELIVERY').expect(404);
      await post(early.id, 'OUT_FOR_DELIVERY').expect(400);
      const out = await post(mine.id, 'OUT_FOR_DELIVERY').expect(200);
      expect(out.body.status).toBe('OUT_FOR_DELIVERY');
      // a cash order is delivered with the method the money came in by
      const delivered = await post(mine.id, 'COMPLETED', { collectedMethod: 'CASH' }).expect(200);
      expect(delivered.body.status).toBe('COMPLETED');
      await post(mine.id, 'COMPLETED', { collectedMethod: 'CASH' }).expect(400);

      const otherRest = await createRestaurant(t.http, (await registerAndLogin(t.http, 'o2@shop.com', 'O2')).accessToken, 'Other Bistro');
      await upgradeToPro(t.prisma, otherRest.id);
      const foreign = await order(otherRest.id, 1, { courierUserId: c1.userId });
      await post(foreign.id, 'OUT_FOR_DELIVERY').expect(404);
    });
  });

  describe('super admin controls the plan limit', () => {
    it('only a platform admin changes maxCouriers, with an audit entry; couriers show per restaurant', async () => {
      const { owner, rest } = await setup();
      await addStaff(t, rest.id, 'COURIER', 'c1@shop.com');
      const admin = await registerAndLogin(t.http, 'root@platform.com', 'Root');
      await makePlatformAdmin(t.prisma, admin.userId);
      const pro = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });

      await t.http.patch(`/api/v1/admin/plans/${pro.id}`).set('Authorization', bearer(owner)).send({ maxCouriers: 9 }).expect(403);
      await t.http.patch(`/api/v1/admin/plans/${pro.id}`).send({ maxCouriers: 9 }).expect(401);
      await t.http.patch(`/api/v1/admin/plans/${pro.id}`).set('Authorization', bearer(admin)).send({ maxCouriers: -1 }).expect(400);
      const ok = await t.http.patch(`/api/v1/admin/plans/${pro.id}`).set('Authorization', bearer(admin)).send({ maxCouriers: 9 }).expect(200);
      expect(ok.body.maxCouriers).toBe(9);
      const audit = await t.prisma.adminAuditLog.findFirst({ where: { action: 'plans.update' } });
      expect(audit).toMatchObject({ adminId: admin.userId, targetId: pro.id });
      expect(JSON.stringify(audit?.metadata ?? audit)).toContain('maxCouriers');

      const list = await t.http.get('/api/v1/admin/restaurants').set('Authorization', bearer(admin)).expect(200);
      expect(list.body.find((x: { id: string }) => x.id === rest.id).couriers).toBe(1);
    });
  });
});
