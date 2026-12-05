-- A shift keeps the currency it ran under, so a currency change never relabels
-- a closed shift's reports. Nullable: shifts opened before this column existed
-- fall back to the restaurant's currency, which is the same value they ran under.
ALTER TABLE "Shift" ADD COLUMN "currency" CHAR(3);
