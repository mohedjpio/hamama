-- A discount applied at the till: real money, so the order's total, the
-- collected amount and every report that reads them follow it.
ALTER TABLE "Order"
  ADD COLUMN "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "discountKind" VARCHAR(10),
  ADD COLUMN "discountValue" DECIMAL(12,2),
  ADD COLUMN "discountReason" TEXT,
  ADD COLUMN "discountedByUserId" UUID,
  ADD COLUMN "discountedAt" TIMESTAMPTZ;

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_discountedByUserId_fkey"
  FOREIGN KEY ("discountedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
