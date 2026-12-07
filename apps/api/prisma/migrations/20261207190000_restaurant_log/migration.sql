-- Restaurant log: one timeline per restaurant, two event sources.
--
-- AdminAuditLog already carried the platform-console actions. It gains:
--   source    "admin" (default) or "system" - so the timeline can say whether
--             the platform team did something or the tenant's own machinery did.
--   adminId   nullable - a system event has no admin behind it.
--   dedupeKey one row per admin + restaurant + minute for reads. Postgres
--             treats NULLs as distinct, so the unique index only constrains
--             the coalesced read rows.
--   count     how many reads landed in that minute.
--   updatedAt last time the row was touched (the coalesced read's last hit).

ALTER TABLE "AdminAuditLog" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'admin';
ALTER TABLE "AdminAuditLog" ADD COLUMN "dedupeKey" TEXT;
ALTER TABLE "AdminAuditLog" ADD COLUMN "count" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "AdminAuditLog" ADD COLUMN "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE "AdminAuditLog" ALTER COLUMN "adminId" DROP NOT NULL;

CREATE UNIQUE INDEX "AdminAuditLog_dedupeKey_key" ON "AdminAuditLog"("dedupeKey");
CREATE INDEX "AdminAuditLog_targetType_targetId_createdAt_idx" ON "AdminAuditLog"("targetType", "targetId", "createdAt");
