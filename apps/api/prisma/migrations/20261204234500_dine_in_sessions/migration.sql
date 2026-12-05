-- Dine-in sessions: a table's session lives inside one shift, so the tables tab
-- resets with every shift while the printed QR token never changes.
--
-- Also links an order to the table it came from and to that session. Both are
-- nullable: an order placed while no till is open belongs to no shift yet, so it
-- has no session either, and the shift that opens later adopts it (the same path
-- an external order takes).

CREATE TABLE "TableSession" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "openedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ,

    CONSTRAINT "TableSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TableSession_tableId_shiftId_key" ON "TableSession"("tableId", "shiftId");
CREATE INDEX "TableSession_restaurantId_shiftId_idx" ON "TableSession"("restaurantId", "shiftId");

ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_restaurantId_fkey"
    FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_tableId_fkey"
    FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- The shift foreign key is added by the shifts migration (20261206180000):
-- "Shift" is created there, later in the chain, so this migration cannot
-- reference it yet. The column stays NOT NULL here.

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "tableId" UUID;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "sessionId" UUID;

ALTER TABLE "Order" ADD CONSTRAINT "Order_tableId_fkey"
    FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "TableSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Order_tableId_idx" ON "Order"("tableId");
CREATE INDEX "Order_sessionId_idx" ON "Order"("sessionId");

-- Tenant isolation
ALTER TABLE "TableSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TableSession" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TableSession"
    USING ("restaurantId" = app_tenant_id())
    WITH CHECK ("restaurantId" = app_tenant_id());
