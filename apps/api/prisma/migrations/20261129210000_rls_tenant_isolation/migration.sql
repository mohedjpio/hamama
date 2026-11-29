-- Row-Level Security tenant isolation.
--
-- Model: shared database, shared schema, one row-ownership column
-- ("restaurantId") enforced by Postgres itself. The app connects as the
-- non-superuser role menusaas_app (NOBYPASSRLS) and sets the tenant context
-- per transaction via SELECT set_config('app.tenant_id', <id>, true).
-- Superusers (migrations, seeds, test helpers) and the dedicated bypass
-- client (public slug resolution, membership check, Paymob webhook,
-- superadmin console) are the only paths around the policies.

-- 1. Application role (non-superuser, cannot bypass RLS).
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'menusaas_app') THEN
    CREATE ROLE menusaas_app LOGIN PASSWORD 'menusaas_app';
  END IF;
END
$$;

-- Database name is resolved at apply time, not hardcoded, so the migration
-- works on any database (prod name need not be "menusaas").
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO menusaas_app', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO menusaas_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO menusaas_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO menusaas_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO menusaas_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO menusaas_app;

-- 2. Tenant-context accessor: NULL when unset -> every policy fails closed.
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

-- 3. Tenant tables carrying "restaurantId": ENABLE + FORCE + single policy.
DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'Branch', 'Category', 'CouponRedemption', 'DailyAnalytics', 'DeliveryZone',
    'Invoice', 'MediaAsset', 'Menu', 'MenuDesignSetting', 'MenuEvent',
    'MenuTheme', 'ModifierGroup', 'ModifierOption', 'Order',
    'PaymentTransaction', 'Product', 'ProductImage', 'ProductModifierGroup',
    'ProductVariant', 'RestaurantDomain', 'RestaurantMember', 'RestaurantSetting',
    'Subscription'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING ("restaurantId" = app_tenant_id()) WITH CHECK ("restaurantId" = app_tenant_id())',
      t
    );
  END LOOP;
END
$$;

-- 4. Tenant root: members see/update only their own restaurant. Registration
--    cannot use an open INSERT policy (Prisma's INSERT...RETURNING requires a
--    passing SELECT policy), so restaurant creation goes through the bypass
--    client and the tenant context is entered afterwards.
ALTER TABLE "Restaurant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Restaurant" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON "Restaurant"
  USING (id = app_tenant_id())
  WITH CHECK (id = app_tenant_id());

-- 5. Child tables without their own restaurantId: isolate through the parent.
ALTER TABLE "OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OrderItem"
  USING (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderItem"."orderId" AND o."restaurantId" = app_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderItem"."orderId" AND o."restaurantId" = app_tenant_id()));

ALTER TABLE "Refund" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Refund" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Refund"
  USING (EXISTS (SELECT 1 FROM "PaymentTransaction" pt WHERE pt.id = "Refund"."transactionId" AND pt."restaurantId" = app_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "PaymentTransaction" pt WHERE pt.id = "Refund"."transactionId" AND pt."restaurantId" = app_tenant_id()));

-- 6. Platform-internal tables: RLS enabled with no permissive policy, so the
--    app role is denied outright; only superuser / BYPASSRLS clients reach them.
DO $$
DECLARE
  t text;
  platform_tables text[] := ARRAY[
    'PlatformAdmin', 'PlatformRole', 'PlatformPermission', 'AdminAuditLog',
    'PaymentWebhookEvent'
  ];
BEGIN
  FOREACH t IN ARRAY platform_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END
$$;

-- Left global (no RLS): User, EmailUsage, Session, RefreshToken,
-- EmailVerification, PasswordReset (cross-tenant auth by design),
-- Plan (platform catalog), Coupon (platform catalog).
