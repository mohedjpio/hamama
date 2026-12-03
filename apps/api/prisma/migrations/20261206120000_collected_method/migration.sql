-- How a cash order was collected at handover. Record only: nothing here touches
-- paymentStatus or any Paymob state.
CREATE TYPE "CollectedMethod" AS ENUM ('CASH', 'CARD', 'INSTAPAY', 'EWALLET');
ALTER TABLE "Order" ADD COLUMN "collectedMethod" "CollectedMethod",
  ADD COLUMN "collectedByUserId" UUID,
  ADD COLUMN "collectedAt" TIMESTAMPTZ;
ALTER TABLE "Order" ADD CONSTRAINT "Order_collectedByUserId_fkey"
  FOREIGN KEY ("collectedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
