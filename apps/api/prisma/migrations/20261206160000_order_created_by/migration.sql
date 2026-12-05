-- Counter orders: the staff member who keyed the order in. NULL for orders the
-- customer placed from the public menu.
ALTER TABLE "Order" ADD COLUMN "createdByUserId" UUID;
ALTER TABLE "Order" ADD CONSTRAINT "Order_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
