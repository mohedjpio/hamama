-- Append-only status trail: one row per status change, with who made it.
-- Rows are only ever inserted; nothing updates or deletes them.
CREATE TABLE "OrderStatusLog" (
  "id" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "status" "OrderStatus" NOT NULL,
  "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actorUserId" UUID,
  CONSTRAINT "OrderStatusLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderStatusLog_orderId_at_idx" ON "OrderStatusLog"("orderId", "at");
CREATE INDEX "OrderStatusLog_status_at_idx" ON "OrderStatusLog"("status", "at");
ALTER TABLE "OrderStatusLog" ADD CONSTRAINT "OrderStatusLog_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderStatusLog" ADD CONSTRAINT "OrderStatusLog_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
