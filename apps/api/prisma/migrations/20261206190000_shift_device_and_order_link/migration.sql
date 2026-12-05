-- Shifts move from one-per-restaurant to one-per-device, so two cashiers on two
-- tills can both be open. The till identity lives on the shift row, which is why
-- a shift also survives the browser being closed.
ALTER TABLE "Shift" ADD COLUMN "deviceId" VARCHAR(64) NOT NULL DEFAULT 'legacy';
ALTER TABLE "Shift" ALTER COLUMN "deviceId" DROP DEFAULT;

DROP INDEX "Shift_one_open_per_restaurant";
DROP INDEX "Shift_one_open_per_user";

CREATE UNIQUE INDEX "Shift_one_open_per_device" ON "Shift"("restaurantId", "deviceId") WHERE "status" = 'OPEN';

-- Counter orders belong to the shift they were keyed in under, so a close can
-- refuse while one of them is still undelivered.
ALTER TABLE "Order" ADD COLUMN "shiftId" UUID;
CREATE INDEX "Order_restaurantId_shiftId_idx" ON "Order"("restaurantId", "shiftId");
ALTER TABLE "Order" ADD CONSTRAINT "Order_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;
