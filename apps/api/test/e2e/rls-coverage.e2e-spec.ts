import { PrismaClient } from '@prisma/client';

/**
 * RLS coverage guard: every table that can hold tenant data must be protected by
 * Postgres itself, not by whoever remembered to add a policy.
 *
 * The migration that introduced RLS listed its tables by hand, so a new table
 * added by a later migration silently lands outside the policy. This test reads
 * the catalog instead: it takes every base table carrying a "restaurantId"
 * column, then every table that points at one of those through a foreign key
 * (a child like OrderItem or OrderEditLog reaches tenant data through its
 * parent), and fails naming any of them that is not enabled, forced and covered
 * by a policy that actually references the tenant function.
 *
 * It runs as the superuser client (DATABASE_URL) because the catalog is not
 * tenant data; the app role cannot even read pg_class for these checks.
 */
describe('RLS coverage', () => {
  const su = new PrismaClient();

  afterAll(async () => {
    await su.$disconnect();
  });

  type Row = {
    name: string;
    has_restaurant_id: boolean;
    rls_enabled: boolean;
    rls_forced: boolean;
    policies: number;
    tenant_scoped_policies: number;
    via: string | null;
  };

  const load = () =>
    su.$queryRaw<Row[]>`
      WITH RECURSIVE base AS (
        SELECT c.relname AS name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      ), cols AS (
        SELECT table_name, bool_or(column_name = 'restaurantId') AS has_restaurant_id
        FROM information_schema.columns
        WHERE table_schema = 'public'
        GROUP BY table_name
      ), fks AS (
        SELECT tc.table_name AS child, ccu.table_name AS parent
        FROM information_schema.table_constraints tc
        JOIN information_schema.constraint_column_usage ccu
          ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
      ), tenant AS (
        -- tenant roots: they own a restaurantId column
        SELECT b.name
        FROM base b JOIN cols c ON c.table_name = b.name
        WHERE c.has_restaurant_id
        UNION
        -- children: they reach tenant data through a parent already covered
        SELECT f.child
        FROM fks f JOIN tenant t ON t.name = f.parent
      ), pol AS (
        SELECT tablename,
               count(*) AS policies,
               count(*) FILTER (
                 WHERE coalesce(qual, '') LIKE '%app_tenant_id%'
                    OR coalesce(with_check, '') LIKE '%app_tenant_id%'
               ) AS tenant_scoped_policies
        FROM pg_policies
        WHERE schemaname = 'public'
        GROUP BY tablename
      )
      SELECT b.name,
             coalesce(cols.has_restaurant_id, false) AS has_restaurant_id,
             b.rls_enabled,
             b.rls_forced,
             coalesce(pol.policies, 0)::int AS policies,
             coalesce(pol.tenant_scoped_policies, 0)::int AS tenant_scoped_policies,
             CASE WHEN coalesce(cols.has_restaurant_id, false) THEN NULL
                  ELSE (SELECT min(f2.parent) FROM fks f2 JOIN tenant t ON t.name = f2.parent WHERE f2.child = b.name)
             END AS via
      FROM base b
      LEFT JOIN cols ON cols.table_name = b.name
      LEFT JOIN pol ON pol.tablename = b.name
      ORDER BY b.name
    `;

  it('every tenant table and every tenant child table is covered by an RLS policy', async () => {
    const rows = await load();
    const required = rows.filter((r) => r.has_restaurant_id || r.via !== null);

    // Guard the guard: if the catalog query itself broke, an empty required set
    // would make this test pass while proving nothing.
    expect(required.length).toBeGreaterThan(25);
    expect(required.filter((r) => r.has_restaurant_id).length).toBeGreaterThan(20);

    const offenders = required
      .filter((r) => !r.rls_enabled || !r.rls_forced || r.tenant_scoped_policies === 0)
      .map((r) => {
        const why = [
          r.rls_enabled ? null : 'RLS not enabled',
          r.rls_forced ? null : 'RLS not forced',
          r.tenant_scoped_policies === 0
            ? r.policies === 0
              ? 'no policy'
              : `no policy referencing app_tenant_id (${r.policies} other policy)`
            : null,
        ].filter(Boolean);
        return `${r.name} (${r.has_restaurant_id ? 'has restaurantId' : `via ${r.via}`}): ${why.join(', ')}`;
      });

    expect(offenders).toEqual([]);
  });

  it('a policy that does not reference the tenant function does not count as coverage', async () => {
    // Proves the check above is not satisfied by a permissive policy: the
    // existing policies all route through app_tenant_id(), so the count of
    // tenant-scoped policies equals the count of policies on every covered
    // table, and any table where they differ is reported rather than ignored.
    const rows = await load();
    const suspicious = rows
      .filter((r) => r.policies > 0 && r.tenant_scoped_policies < r.policies)
      .map((r) => r.name);
    expect(suspicious).toEqual([]);
  });
});
