-- Couriers: many per restaurant (the one-account-per-role index now skips COURIER),
-- a plan limit, and the courier assigned to an order.
DROP INDEX "RestaurantMember_one_per_staff_role";
CREATE UNIQUE INDEX "RestaurantMember_one_per_staff_role"
  ON "RestaurantMember"("restaurantId", "role") WHERE "role" NOT IN ('OWNER', 'COURIER');

ALTER TABLE "Plan" ADD COLUMN "maxCouriers" INTEGER NOT NULL DEFAULT 0;
UPDATE "Plan" SET "maxCouriers" = 5 WHERE "code" = 'pro';

ALTER TABLE "Order" ADD COLUMN "courierUserId" UUID, ADD COLUMN "courierAssignedAt" TIMESTAMPTZ;
ALTER TABLE "Order" ADD CONSTRAINT "Order_courierUserId_fkey"
  FOREIGN KEY ("courierUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Order_restaurantId_courierUserId_idx" ON "Order"("restaurantId", "courierUserId");
