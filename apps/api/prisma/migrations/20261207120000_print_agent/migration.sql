-- Till print agent: paired devices, pairing codes, and the server-side print queue.
CREATE TYPE "PrintJobStatus" AS ENUM ('PENDING', 'CLAIMED', 'PRINTED', 'FAILED');

CREATE TABLE "PrintDevice" (
  "id" UUID NOT NULL,
  "restaurantId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "lastSeenAt" TIMESTAMPTZ,
  "revokedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrintDevice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrintDevice_tokenHash_key" ON "PrintDevice"("tokenHash");
CREATE INDEX "PrintDevice_restaurantId_idx" ON "PrintDevice"("restaurantId");

CREATE TABLE "PrintPairing" (
  "id" UUID NOT NULL,
  "restaurantId" UUID NOT NULL,
  "codeHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "usedAt" TIMESTAMPTZ,
  "createdByUserId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrintPairing_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrintPairing_codeHash_key" ON "PrintPairing"("codeHash");
CREATE INDEX "PrintPairing_restaurantId_idx" ON "PrintPairing"("restaurantId");

CREATE TABLE "PrintJob" (
  "id" UUID NOT NULL,
  "restaurantId" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "orderId" UUID,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "PrintJobStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt" TIMESTAMPTZ,
  "printedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrintJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrintJob_deviceId_orderId_kind_key" ON "PrintJob"("deviceId", "orderId", "kind");
CREATE INDEX "PrintJob_deviceId_status_nextAttemptAt_idx" ON "PrintJob"("deviceId", "status", "nextAttemptAt");
CREATE INDEX "PrintJob_restaurantId_status_idx" ON "PrintJob"("restaurantId", "status");

ALTER TABLE "PrintDevice" ADD CONSTRAINT "PrintDevice_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrintPairing" ADD CONSTRAINT "PrintPairing_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "PrintDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrintJob" ADD CONSTRAINT "PrintJob_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant isolation, same model as the other restaurant tables.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['PrintDevice', 'PrintPairing', 'PrintJob'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("restaurantId" = app_tenant_id()) WITH CHECK ("restaurantId" = app_tenant_id())', t);
  END LOOP;
END
$$;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PrintDevice", "PrintPairing", "PrintJob" TO menusaas_app;
