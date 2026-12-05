-- Report and analytics paths filter one restaurant by a date range, with no
-- status to narrow it, so the existing (restaurantId, status, createdAt) index
-- cannot serve them. Two indexes, no behaviour change.
CREATE INDEX "Order_restaurantId_createdAt_idx" ON "Order"("restaurantId", "createdAt");
CREATE INDEX "Order_restaurantId_collectedByUserId_collectedAt_idx" ON "Order"("restaurantId", "collectedByUserId", "collectedAt");
