-- Append-only trail of order edits: who changed what, when, from what to what.
-- Rows are only ever inserted. The order keeps its number and creation time.
CREATE TABLE "OrderEditLog" (
  "id" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actorUserId" UUID,
  "changes" JSONB NOT NULL DEFAULT '[]',
  CONSTRAINT "OrderEditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderEditLog_orderId_at_idx" ON "OrderEditLog"("orderId", "at");
ALTER TABLE "OrderEditLog" ADD CONSTRAINT "OrderEditLog_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderEditLog" ADD CONSTRAINT "OrderEditLog_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
