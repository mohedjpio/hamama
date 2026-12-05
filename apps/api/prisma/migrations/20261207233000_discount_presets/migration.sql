-- Discounts as things the shop defines once and the till offers, with a copy of
-- the preset's name on every order so history never changes under it.
CREATE TABLE "DiscountPreset" (
  "id" UUID NOT NULL,
  "restaurantId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "kind" VARCHAR(10) NOT NULL,
  "value" DECIMAL(12,2) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "DiscountPreset_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "DiscountPreset"
  ADD CONSTRAINT "DiscountPreset_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "DiscountPreset_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "DiscountPreset_restaurantId_isActive_idx" ON "DiscountPreset"("restaurantId", "isActive");

ALTER TABLE "Order"
  ADD COLUMN "discountPresetId" UUID,
  ADD COLUMN "discountPresetName" TEXT;

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_discountPresetId_fkey" FOREIGN KEY ("discountPresetId") REFERENCES "DiscountPreset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The presets are tenant data like everything else: same policy as the rest.
ALTER TABLE "DiscountPreset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiscountPreset" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DiscountPreset"
  USING ("restaurantId" = app_tenant_id())
  WITH CHECK ("restaurantId" = app_tenant_id());
