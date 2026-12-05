DROP INDEX "PrintJob_deviceId_orderId_kind_key";
ALTER TABLE "PrintJob" ALTER COLUMN "deviceId" DROP NOT NULL;
ALTER TABLE "PrintJob" ADD COLUMN "claimedBy" TEXT;
CREATE UNIQUE INDEX "PrintJob_restaurantId_orderId_kind_key" ON "PrintJob"("restaurantId", "orderId", "kind");
