-- Dine-in tables: a table is a physical spot in the shop whose QR carries a
-- public token, so a guest who scans it orders from that table.
--
-- The table is tenant data like everything else: RLS is enabled, forced, and the
-- policy routes through app_tenant_id() so a query without a tenant context sees
-- nothing. The RLS coverage guard (test/e2e/rls-coverage.e2e-spec.ts) reads the
-- catalog and fails on this table if any of the three is missing.

CREATE TABLE "DiningTable" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER,
    "token" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "DiningTable_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DiningTable_token_key" ON "DiningTable"("token");
CREATE UNIQUE INDEX "DiningTable_restaurantId_name_key" ON "DiningTable"("restaurantId", "name");
CREATE INDEX "DiningTable_restaurantId_sortOrder_idx" ON "DiningTable"("restaurantId", "sortOrder");

ALTER TABLE "DiningTable" ADD CONSTRAINT "DiningTable_restaurantId_fkey"
    FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant isolation
ALTER TABLE "DiningTable" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiningTable" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DiningTable"
    USING ("restaurantId" = app_tenant_id())
    WITH CHECK ("restaurantId" = app_tenant_id());
