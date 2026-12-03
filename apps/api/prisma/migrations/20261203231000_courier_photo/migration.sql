-- The courier's own photo: uploaded by him, shown to the customer and on the
-- couriers page. Nullable, so existing members are unchanged.
ALTER TABLE "RestaurantMember" ADD COLUMN "photoUrl" text;
