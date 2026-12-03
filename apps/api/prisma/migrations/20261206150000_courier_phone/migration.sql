-- The courier's own phone, shown to the customer in the order chat only when
-- he turns sharing on (RestaurantMember.sharePhone, off by default).
ALTER TABLE "RestaurantMember" ADD COLUMN "phone" TEXT;
