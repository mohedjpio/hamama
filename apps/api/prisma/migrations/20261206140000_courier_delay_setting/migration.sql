-- Owner-editable: an order counts as delayed past this many minutes from READY to delivered.
ALTER TABLE "Restaurant" ADD COLUMN "courierDelayMinutes" INTEGER NOT NULL DEFAULT 45;
