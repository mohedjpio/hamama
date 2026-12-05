-- Where the restaurant is, so the owner can drop a pin and get a suggested
-- timezone offset. All three columns are nullable: every existing restaurant
-- keeps exactly what it had.
ALTER TABLE "Restaurant"
  ADD COLUMN "latitude" DECIMAL(9, 6),
  ADD COLUMN "longitude" DECIMAL(9, 6),
  ADD COLUMN "timezoneSource" VARCHAR(10);
