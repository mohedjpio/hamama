-- Per-weekday opening hours JSON (see src/common/opening-hours.ts); null = always open
ALTER TABLE "RestaurantSetting" ADD COLUMN "openingHours" JSONB;
