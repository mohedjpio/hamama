-- A courier can let the customer see his phone in the order chat. Off by default.
ALTER TABLE "RestaurantMember" ADD COLUMN "sharePhone" BOOLEAN NOT NULL DEFAULT false;
