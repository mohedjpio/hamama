import { PrismaClient, Prisma } from '@prisma/client';

/**
 * DB-level RLS proof. Every assertion here runs through a client connected
 * as menusaas_app (APP_DATABASE_URL), the non-superuser role WITHOUT
 * BYPASSRLS, so Postgres itself enforces the outcome; the application layer
 * cannot influence it. Fixtures are created with the superuser client
 * (DATABASE_URL), which RLS does not constrain.
 */
describe('row-level security tenant isolation', () => {
  const su = new PrismaClient(); // superuser (DATABASE_URL): seeds fixtures
  const app = new PrismaClient({
    datasources: { db: { url: process.env.APP_DATABASE_URL } },
  });

  let tenantA: string;
  let tenantB: string;
  let menuA: string;
  let menuB: string;
  let orderB: string;

  const asTenant = <T>(restaurantId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    app.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${restaurantId}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    const stamp = Date.now();
    const a = await su.restaurant.create({ data: { name: 'RLS A', slug: `rls-a-${stamp}` } });
    const b = await su.restaurant.create({ data: { name: 'RLS B', slug: `rls-b-${stamp}` } });
    tenantA = a.id;
    tenantB = b.id;
    const ma = await su.menu.create({ data: { restaurantId: tenantA, name: 'Menu A' } });
    const mb = await su.menu.create({ data: { restaurantId: tenantB, name: 'Menu B' } });
    menuA = ma.id;
    menuB = mb.id;
    const ob = await su.order.create({
      data: {
        restaurantId: tenantB, orderNumber: 990001, type: 'PICKUP',
        customerName: 'B Customer', customerPhone: '01000000001',
        subtotal: 10, total: 10, currency: 'EGP',
        items: { create: [{ productName: 'B Item', quantity: 1, unitPrice: 10, lineTotal: 10 }] },
      },
    });
    orderB = ob.id;
  });

  afterAll(async () => {
    await su.restaurant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await app.$disconnect();
    await su.$disconnect();
  });

  it('denies every tenant-table read when no tenant context is set', async () => {
    const menus = await app.$queryRaw<{ id: string }[]>`SELECT id FROM "Menu"`;
    expect(menus).toHaveLength(0);
    const orders = await app.$queryRaw<{ id: string }[]>`SELECT id FROM "Order"`;
    expect(orders).toHaveLength(0);
    const restaurants = await app.$queryRaw<{ id: string }[]>`SELECT id FROM "Restaurant"`;
    expect(restaurants).toHaveLength(0);
  });

  it('scopes reads to the tenant even when the query omits the restaurantId filter', async () => {
    const menus = await asTenant(tenantA, (tx) => tx.menu.findMany());
    expect(menus.map((m) => m.id)).toEqual([menuA]);

    // Raw SQL without any WHERE clause: Postgres still returns only tenant A.
    const raw = await asTenant(tenantA, (tx) =>
      tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Menu"`,
    );
    expect(raw.map((r) => r.id)).toEqual([menuA]);
  });

  it('covers the tables added after the RLS migration: shift, status log, edit log, chat', async () => {
    // These four were created by later migrations and had no policy at all, so
    // the app role could read them across tenants. They are isolated through
    // their own restaurantId or through the parent order, like OrderItem.
    const staff = await su.user.create({
      data: { email: `rls-staff-${Date.now()}@shop.test`, passwordHash: 'x', name: 'Staff' },
    });
    const shiftB = await su.shift.create({
      data: { restaurantId: tenantB, userId: staff.id, deviceId: 'rls-till', openingCash: 0 },
    });
    const statusB = await su.orderStatusLog.create({ data: { orderId: orderB, status: 'CONFIRMED' } });
    const editB = await su.orderEditLog.create({ data: { orderId: orderB, changes: [] } });
    const chatB = await su.orderChatMessage.create({ data: { orderId: orderB, side: 'CUSTOMER', body: 'hello' } });

    const ids = async (rid: string) => {
      const [shifts, statuses, edits, chats] = await Promise.all([
        asTenant(rid, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Shift"`),
        asTenant(rid, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "OrderStatusLog"`),
        asTenant(rid, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "OrderEditLog"`),
        asTenant(rid, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "OrderChatMessage"`),
      ]);
      return {
        shifts: shifts.map((r) => r.id), statuses: statuses.map((r) => r.id),
        edits: edits.map((r) => r.id), chats: chats.map((r) => r.id),
      };
    };

    // tenant A sees none of tenant B's rows, even with no WHERE clause
    expect(await ids(tenantA)).toEqual({ shifts: [], statuses: [], edits: [], chats: [] });
    // tenant B sees its own
    const b = await ids(tenantB);
    expect(b.shifts).toEqual([shiftB.id]);
    expect(b.statuses).toEqual([statusB.id]);
    expect(b.edits).toEqual([editB.id]);
    expect(b.chats).toEqual([chatB.id]);

    // and cannot write into tenant B's order from tenant A's context
    await expect(
      asTenant(tenantA, (tx) => tx.orderStatusLog.create({ data: { orderId: orderB, status: 'READY' } })),
    ).rejects.toThrow();
    await expect(
      asTenant(tenantA, (tx) => tx.shift.create({ data: { restaurantId: tenantB, userId: staff.id, deviceId: 'forged' } })),
    ).rejects.toThrow();

    // no tenant context at all: still nothing
    const none = await app.$queryRaw<{ id: string }[]>`SELECT id FROM "OrderStatusLog"`;
    expect(none).toHaveLength(0);
  });

  it('blocks cross-tenant writes even when the query targets the other tenant', async () => {
    // INSERT with someone else's restaurantId violates the WITH CHECK.
    await expect(
      asTenant(tenantA, (tx) =>
        tx.menu.create({ data: { restaurantId: tenantB, name: 'Forged' } }),
      ),
    ).rejects.toThrow();

    // UPDATE aimed at B's row under A's context matches zero rows.
    const updated = await asTenant(tenantA, (tx) =>
      tx.menu.updateMany({ where: { id: menuB }, data: { name: 'Hijacked' } }),
    );
    expect(updated.count).toBe(0);
    const stillB = await su.menu.findUnique({ where: { id: menuB } });
    expect(stillB?.name).toBe('Menu B');

    // DELETE aimed at B's row under A's context matches zero rows.
    const deleted = await asTenant(tenantA, (tx) =>
      tx.menu.deleteMany({ where: { id: menuB } }),
    );
    expect(deleted.count).toBe(0);
  });

  it('isolates child tables without their own restaurantId through the parent', async () => {
    const items = await asTenant(tenantA, (tx) =>
      tx.$queryRaw<{ id: string }[]>`SELECT id FROM "OrderItem"`,
    );
    expect(items).toHaveLength(0);
    const ownOrderVisibleOnlyToB = await asTenant(tenantB, (tx) =>
      tx.$queryRaw<{ id: string }[]>`SELECT oi.id FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId" WHERE o.id = ${orderB}::uuid`,
    );
    expect(ownOrderVisibleOnlyToB).toHaveLength(1);
  });

  it('hides other tenants at the Restaurant root table', async () => {
    const visible = await asTenant(tenantA, (tx) =>
      tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Restaurant"`,
    );
    expect(visible.map((r) => r.id)).toEqual([tenantA]);
  });

  it('denies platform-internal tables to the app role entirely', async () => {
    const rows = await app.$queryRaw<{ userId: string }[]>`SELECT "userId" FROM "PlatformAdmin"`;
    expect(rows).toHaveLength(0);
    const events = await app.$queryRaw<{ id: string }[]>`SELECT id FROM "PaymentWebhookEvent"`;
    expect(events).toHaveLength(0);
  });

  it('leaves global auth tables reachable (cross-tenant by design)', async () => {
    const u = await su.user.create({
      data: { email: `rls-${Date.now()}@example.com`, passwordHash: 'x', name: 'RLS' },
    });
    const users = await app.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${u.id}::uuid`;
    expect(users).toHaveLength(1);
  });
});
