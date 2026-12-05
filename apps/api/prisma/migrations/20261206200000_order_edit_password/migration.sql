-- One order edit password per restaurant, set by the manager or the owner.
-- Editing an order and cancelling one sit behind it; collecting money and
-- marking an order delivered do not.
ALTER TABLE "Restaurant" ADD COLUMN "editPasswordHash" TEXT;
