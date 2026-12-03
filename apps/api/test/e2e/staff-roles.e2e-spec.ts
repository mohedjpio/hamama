import * as http from 'http';
import { AddressInfo } from 'net';
import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * Staff roles (owner / manager / cashier / kitchen): plan limits, email
 * invites, per-role API enforcement, kitchen privacy, downgrade behaviour and
 * the order flow across roles. Real PostgreSQL, real HTTP.
 */
describe('Staff roles, invites and kitchen flow (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function shop() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Role Bistro');
    const menu = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } });
    const cat = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' } });
    const product = await t.prisma.product.create({ data: { restaurantId: rest.id, categoryId: cat.id, name: 'Fries', basePrice: 50 } });
    return { owner, rest, product };
  }

  async function placeOrder(rest: { slug: string }, productId: string, n = 1) {
    const res = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: `Zeinab ${n}`, customerPhone: `0109778100${n}`, customerNotes: 'no onions',
      items: [{ productId, quantity: 2 }],
    }).expect(201);
    return res.body as { orderNumber: number };
  }

  async function orderId(restId: string, orderNumber: number): Promise<string> {
    const o = await t.prisma.order.findFirstOrThrow({ where: { restaurantId: restId, orderNumber } });
    return o.id;
  }

  describe('plan limits and invites', () => {
    it('free plan (owner only): inviting staff is refused with STAFF_NOT_IN_PLAN', async () => {
      const { owner, rest } = await shop();
      const res = await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'k@shop.com', role: 'KITCHEN' }).expect(403);
      expect(res.body.code).toBe('STAFF_NOT_IN_PLAN');
      const ov = await t.http.get(`/api/v1/restaurants/${rest.id}/staff`).set('Authorization', bearer(owner)).expect(200);
      expect(ov.body.staffAllowed).toBe(false);
    });

    it('pro plan: exactly one account per role, pending invites count, OWNER cannot be invited', async () => {
      const { owner, rest } = await shop();
      await upgradeToPro(t.prisma, rest.id);
      for (const role of ['MANAGER', 'CASHIER', 'KITCHEN']) {
        const r = await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
          .set('Authorization', bearer(owner)).send({ email: `${role.toLowerCase()}@shop.com`, role }).expect(201);
        expect(r.body.emailSent).toBe(true);
      }
      const dup = await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'other@shop.com', role: 'CASHIER' }).expect(409);
      expect(dup.body.code).toBe('STAFF_ROLE_TAKEN');
      await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'boss@shop.com', role: 'OWNER' }).expect(400);
      const ov = await t.http.get(`/api/v1/restaurants/${rest.id}/staff`).set('Authorization', bearer(owner)).expect(200);
      expect(ov.body.invites).toHaveLength(3);
      // The token hash is stored, never the token; it is not in any response.
      expect(JSON.stringify(ov.body)).not.toContain(t.mail.inviteTokens.get('cashier@shop.com'));
    });

    it('a revoked invite frees the role and its link stops working', async () => {
      const { owner, rest } = await shop();
      await upgradeToPro(t.prisma, rest.id);
      const inv = await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'c@shop.com', role: 'CASHIER' }).expect(201);
      const token = t.mail.inviteTokens.get('c@shop.com')!;
      await t.http.delete(`/api/v1/restaurants/${rest.id}/staff/invites/${inv.body.id}`).set('Authorization', bearer(owner)).expect(204);
      await t.http.get(`/api/v1/invites/preview?token=${token}`).expect(400);
      await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'c2@shop.com', role: 'CASHIER' }).expect(201);
    });

    it('new user accepts: sets password, can log in, gets the role; the link is single use', async () => {
      const { owner, rest } = await shop();
      await upgradeToPro(t.prisma, rest.id);
      await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'kit@shop.com', role: 'KITCHEN' }).expect(201);
      const token = t.mail.inviteTokens.get('kit@shop.com')!;

      const pv = await t.http.get(`/api/v1/invites/preview?token=${token}`).expect(200);
      expect(pv.body).toMatchObject({ restaurantName: 'Role Bistro', role: 'KITCHEN', email: 'kit@shop.com', accountExists: false });
      await t.http.get('/api/v1/invites/preview?token=nope').expect(400);

      await t.http.post('/api/v1/invites/accept').send({ token, name: 'Chef', password: 'short' }).expect(400);
      await t.http.post('/api/v1/invites/accept').send({ token, name: 'Chef', password: 'password123' }).expect(201);
      await t.http.post('/api/v1/invites/accept').send({ token, name: 'Chef', password: 'password123' }).expect(400);

      const login = await t.http.post('/api/v1/auth/login').send({ email: 'kit@shop.com', password: 'password123' }).expect(200);
      const me = await t.http.get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
      expect(me.body.user.emailVerified).toBe(true);
      expect(me.body.memberships).toEqual([expect.objectContaining({ role: 'KITCHEN' })]);
    });

    it('existing account must log in and claim with the same email', async () => {
      const { owner, rest } = await shop();
      await upgradeToPro(t.prisma, rest.id);
      const existing = await registerAndLogin(t.http, 'exists@shop.com');
      const stranger = await registerAndLogin(t.http, 'stranger@shop.com');
      await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'exists@shop.com', role: 'MANAGER' }).expect(201);
      const token = t.mail.inviteTokens.get('exists@shop.com')!;
      const r = await t.http.post('/api/v1/invites/accept').send({ token, name: 'X', password: 'password123' }).expect(409);
      expect(r.body.code).toBe('INVITE_LOGIN_REQUIRED');
      await t.http.post('/api/v1/invites/claim').set('Authorization', bearer(stranger)).send({ token }).expect(400);
      await t.http.post('/api/v1/invites/claim').set('Authorization', bearer(existing)).send({ token }).expect(201);
      await t.http.get(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(existing)).expect(200);
    });

    it('an expired invite is rejected', async () => {
      const { owner, rest } = await shop();
      await upgradeToPro(t.prisma, rest.id);
      await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
        .set('Authorization', bearer(owner)).send({ email: 'late@shop.com', role: 'CASHIER' }).expect(201);
      await t.prisma.staffInvite.updateMany({ where: { restaurantId: rest.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await t.http.get(`/api/v1/invites/preview?token=${t.mail.inviteTokens.get('late@shop.com')}`).expect(400);
    });

    it('the database also enforces one account per staff role', async () => {
      const { rest } = await shop();
      await addStaff(t, rest.id, 'CASHIER', 'c1@shop.com');
      const second = await registerAndLogin(t.http, 'c2@shop.com');
      await expect(t.prisma.restaurantMember.create({ data: { restaurantId: rest.id, userId: second.userId, role: 'CASHIER' } })).rejects.toThrow();
    });
  });

  describe('role access matrix (enforced on the API)', () => {
    it.each([
      // [label, method, path builder, expected: owner, manager, cashier, kitchen]  (true = allowed / not 403)
      ['read restaurant', 'get', (r: string) => `/restaurants/${r}`, [true, true, true, true]],
      ['list orders', 'get', (r: string) => `/restaurants/${r}/orders`, [true, true, true, true]],
      ['list menus', 'get', (r: string) => `/restaurants/${r}/menus`, [true, true, true, false]],
      ['analytics overview (revenue)', 'get', (r: string) => `/restaurants/${r}/analytics/overview`, [true, true, false, false]],
      ['subscription (billing)', 'get', (r: string) => `/restaurants/${r}/subscription`, [true, false, false, false]],
      ['invoices (billing)', 'get', (r: string) => `/restaurants/${r}/invoices`, [true, false, false, false]],
      ['staff list', 'get', (r: string) => `/restaurants/${r}/staff`, [true, false, false, false]],
      ['qr', 'get', (r: string) => `/restaurants/${r}/qr`, [true, true, false, false]],
      ['update restaurant', 'patch', (r: string) => `/restaurants/${r}`, [true, true, false, false]],
    ] as const)('%s', async (_label, method, path, expected) => {
      const { owner, rest } = await shop();
      const manager = await addStaff(t, rest.id, 'MANAGER');
      const cashier = await addStaff(t, rest.id, 'CASHIER');
      const kitchen = await addStaff(t, rest.id, 'KITCHEN');
      const users = [owner, manager, cashier, kitchen];
      for (let i = 0; i < users.length; i++) {
        const req = t.http[method](`/api/v1${path(rest.id)}`).set('Authorization', bearer(users[i]));
        const res = method === 'patch' ? await req.send({ name: 'Same Name Bistro' }) : await req;
        const label = ['owner', 'manager', 'cashier', 'kitchen'][i];
        if (expected[i]) expect({ label, status: res.status === 403 || res.status === 401 }).toEqual({ label, status: false });
        else expect({ label, status: res.status }).toEqual({ label, status: 403 });
      }
    });

    it('non-members still get 404 and anonymous 401', async () => {
      const { rest } = await shop();
      const outsider = await registerAndLogin(t.http, 'out@x.com');
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(outsider)).expect(404);
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).expect(401);
    });
  });

  describe('kitchen privacy and permitted transitions', () => {
    it('kitchen sees only CONFIRMED/PREPARING/READY orders without customer data or money', async () => {
      const { owner, rest, product } = await shop();
      const kitchen = await addStaff(t, rest.id, 'KITCHEN');
      const a = await placeOrder(rest, product.id, 1);
      const b = await placeOrder(rest, product.id, 2);
      const idB = await orderId(rest.id, b.orderNumber);
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${idB}/status`).set('Authorization', bearer(owner)).send({ status: 'CONFIRMED' }).expect(200);

      const list = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(kitchen)).expect(200);
      expect(list.body.map((o: { orderNumber: number }) => o.orderNumber)).toEqual([b.orderNumber]);
      const raw = JSON.stringify(list.body);
      for (const secret of ['Zeinab', '0109778100', 'total', 'subtotal', 'customerPhone', 'customerName', 'unitPrice', 'lineTotal']) {
        expect(raw).not.toContain(secret);
      }
      expect(list.body[0]).toMatchObject({ notes: 'no onions', items: [expect.objectContaining({ name: 'Fries', quantity: 2 })] });

      // A NEW order is invisible to the kitchen, by list filter and by direct read.
      const idA = await orderId(rest.id, a.orderNumber);
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${idA}`).set('Authorization', bearer(kitchen)).expect(403);
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders?status=NEW`).set('Authorization', bearer(kitchen)).expect(403);
      // Owner still sees everything, including customer data.
      const full = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(owner)).expect(200);
      expect(full.body).toHaveLength(2);
      expect(JSON.stringify(full.body)).toContain('Zeinab');
    });

    it('kitchen may only set PREPARING and READY; cashier does the rest', async () => {
      const { rest, product } = await shop();
      const kitchen = await addStaff(t, rest.id, 'KITCHEN');
      const cashier = await addStaff(t, rest.id, 'CASHIER');
      const o = await placeOrder(rest, product.id);
      const id = await orderId(rest.id, o.orderNumber);
      const url = `/api/v1/restaurants/${rest.id}/orders/${id}/status`;
      const set = (u: { accessToken: string }, status: string) => t.http.patch(url).set('Authorization', bearer(u)).send({ status });

      await set(kitchen, 'CONFIRMED').expect(403);
      await set(kitchen, 'CANCELLED').expect(403);
      await set(cashier, 'CONFIRMED').expect(200);
      await set(kitchen, 'COMPLETED').expect(403);
      await set(kitchen, 'READY').expect(400); // allowed target, but not valid from CONFIRMED
      await set(kitchen, 'PREPARING').expect(200);
      await set(kitchen, 'READY').expect(200);
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${id}/courier`).set('Authorization', bearer(kitchen)).send({ name: 'x' }).expect(403);
      const seen = await t.http.get(`/api/v1/restaurants/${rest.id}/orders/${id}`).set('Authorization', bearer(cashier)).expect(200);
      expect(seen.body.status).toBe('READY'); // the cashier sees it was marked ready
      await set(cashier, 'COMPLETED').expect(200);
    });
  });

  describe('live stream per role', () => {
    function openStream(restId: string, token: string, wanted: string[], ms: number) {
      const port = (t.app.getHttpServer().address() as AddressInfo).port;
      return new Promise<{ buf: string; req: http.ClientRequest }>((resolve) => {
        let buf = '';
        const timer = setTimeout(() => { req.destroy(); resolve({ buf, req }); }, ms);
        const req = http.get({ port, path: `/api/v1/restaurants/${restId}/orders/stream`, headers: { authorization: `Bearer ${token}` } }, (res) => {
          res.setEncoding('utf8');
          res.on('data', (c: string) => {
            buf += c;
            if (wanted.every((w) => buf.includes(w))) { clearTimeout(timer); req.destroy(); resolve({ buf, req }); }
          });
        });
        req.on('error', () => undefined);
      });
    }

    it('kitchen gets order-status events (no customer data) and never new-order; cashier gets both', async () => {
      const { owner, rest, product } = await shop();
      const kitchen = await addStaff(t, rest.id, 'KITCHEN');
      const cashier = await addStaff(t, rest.id, 'CASHIER');

      const kitchenP = openStream(rest.id, kitchen.accessToken, ['event: order-status'], 3500);
      const cashierP = openStream(rest.id, cashier.accessToken, ['event: new-order', 'event: order-status'], 3500);
      await new Promise((r) => setTimeout(r, 300));
      const o = await placeOrder(rest, product.id);
      const id = await orderId(rest.id, o.orderNumber);
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${id}/status`).set('Authorization', bearer(owner)).send({ status: 'CONFIRMED' }).expect(200);

      const k = (await kitchenP).buf;
      const c = (await cashierP).buf;
      expect(k).toContain('event: order-status');
      expect(k).toContain('"status":"CONFIRMED"');
      expect(k).not.toContain('event: new-order');
      expect(k).not.toContain('Zeinab');
      expect(c).toContain('event: new-order');
      expect(c).toContain('event: order-status');
    });

    it('kitchen does not receive a NEW->CANCELLED style status that is outside its working set', async () => {
      const { owner, rest, product } = await shop();
      const kitchen = await addStaff(t, rest.id, 'KITCHEN');
      const kitchenP = openStream(rest.id, kitchen.accessToken, ['event: order-status'], 1500);
      await new Promise((r) => setTimeout(r, 300));
      const o = await placeOrder(rest, product.id);
      const id = await orderId(rest.id, o.orderNumber);
      await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${id}/status`).set('Authorization', bearer(owner)).send({ status: 'CANCELLED' }).expect(200);
      // The kitchen card has to leave the board, so the status itself is redacted:
      // it gets a GONE signal, never the real CANCELLED/OUT_FOR_DELIVERY/COMPLETED value.
      const kbuf = (await kitchenP).buf;
      expect(kbuf).toContain('"status":"GONE"');
      expect(kbuf).not.toContain('CANCELLED');
      expect(kbuf).not.toContain('Zeinab');
    });
  });

  describe('downgrade', () => {
    it('staff accounts are disabled (data kept) when the plan no longer includes them, and return on upgrade', async () => {
      const { owner, rest } = await shop();
      const cashier = await addStaff(t, rest.id, 'CASHIER');
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier)).expect(200);

      const starter = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
      await t.prisma.subscription.updateMany({ where: { restaurantId: rest.id }, data: { planId: starter.id } });

      const r = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier)).expect(403);
      expect(r.body.code).toBe('STAFF_DISABLED_BY_PLAN');
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(owner)).expect(200);
      const ov = await t.http.get(`/api/v1/restaurants/${rest.id}/staff`).set('Authorization', bearer(owner)).expect(200);
      expect(ov.body.members.find((m: { role: string }) => m.role === 'CASHIER')).toMatchObject({ active: false });
      expect(await t.prisma.restaurantMember.count({ where: { restaurantId: rest.id, role: 'CASHIER' } })).toBe(1);

      await upgradeToPro(t.prisma, rest.id);
      await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', bearer(cashier)).expect(200);
    });
  });
});
