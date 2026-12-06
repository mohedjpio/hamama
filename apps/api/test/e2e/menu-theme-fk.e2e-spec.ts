/**
 * A menu may only point at a theme of its own restaurant - enforced by the
 * database, not only by the service.
 *
 * Menu.themeId used to be a single-column FK to MenuTheme.id, so the tenant
 * match was a rule services had to remember (schema comment R-6). The FK is now
 * composite: (themeId, restaurantId) -> (id, restaurantId).
 *
 * These are raw writes on purpose: the point is what PostgreSQL accepts, not
 * what a service chooses to check. MATCH SIMPLE (the default) skips the check
 * when any referencing column is NULL, which is what keeps a menu without a
 * theme writable - that is the case proven explicitly here, because declaring
 * the FK MATCH FULL by accident would break every existing menu.
 */
import { randomUUID } from 'node:crypto';
import { TestApp, cleanAll, createTestApp } from './app.helper';

describe('Menu -> MenuTheme is tenant-scoped in the database (e2e)', () => {
  let t: TestApp;
  let restA = '';
  let restB = '';
  let themeA = '';
  let themeB = '';

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    const u = await t.prisma.user.create({ data: { email: 'fk-owner@test.com', passwordHash: 'x', name: 'FK' } });
    const a = await t.prisma.restaurant.create({ data: { name: 'FK A', slug: 'fk-a', createdById: u.id } });
    const b = await t.prisma.restaurant.create({ data: { name: 'FK B', slug: 'fk-b', createdById: u.id } });
    restA = a.id;
    restB = b.id;
    themeA = (await t.prisma.menuTheme.create({ data: { restaurantId: restA, name: 'A theme', settings: {} } })).id;
    themeB = (await t.prisma.menuTheme.create({ data: { restaurantId: restB, name: 'B theme', settings: {} } })).id;
  });
  afterAll(async () => { await t.app.close(); });

  const insertMenu = (restaurantId: string, themeId: string | null) =>
    t.prisma.$executeRawUnsafe(
      'INSERT INTO "Menu" (id, "restaurantId", name, "themeId", "createdAt", "updatedAt") VALUES ($1::uuid, $2::uuid, $3, $4::uuid, now(), now())',
      randomUUID(), restaurantId, `raw-${restaurantId.slice(0, 4)}`, themeId,
    );

  const failure = async (fn: () => Promise<unknown>): Promise<string> => {
    try { await fn(); return 'NO ERROR'; } catch (e) {
      const err = e as { code?: string; meta?: { code?: string }; message?: string };
      return `${err.code ?? ''} ${err.meta?.code ?? ''} ${err.message ?? ''}`;
    }
  };

  it("refuses a menu pointing at another restaurant's theme", async () => {
    const msg = await failure(() => insertMenu(restA, themeB));
    // eslint-disable-next-line no-console
    console.log('FK cross-tenant insert ->', msg.replace(/\s+/g, ' ').slice(0, 150));
    expect(msg).toContain('23503');
  });

  it('refuses moving an existing menu onto another restaurant theme', async () => {
    const menu = await t.prisma.menu.create({ data: { restaurantId: restA, name: 'Movable' } });
    const msg = await failure(() => t.prisma.menu.update({ where: { id: menu.id }, data: { themeId: themeB } }));
    // eslint-disable-next-line no-console
    console.log('FK cross-tenant update ->', msg.replace(/\s+/g, ' ').slice(0, 150));
    // typed Prisma queries surface a foreign-key violation as P2003; raw SQL
    // surfaces the PostgreSQL code, 23503. Either means the database refused it.
    expect(msg).toMatch(/23503|P2003/);
  });

  it('still writes a menu with no theme (MATCH SIMPLE skips a null column)', async () => {
    await expect(insertMenu(restA, null)).resolves.toBe(1);
    const menu = await t.prisma.menu.create({ data: { restaurantId: restA, name: 'No theme' } });
    expect(menu.themeId).toBeNull();
  });

  it('accepts the restaurant own theme', async () => {
    const menu = await t.prisma.menu.create({ data: { restaurantId: restA, name: 'Themed', themeId: themeA } });
    expect(menu.themeId).toBe(themeA);
  });
});
