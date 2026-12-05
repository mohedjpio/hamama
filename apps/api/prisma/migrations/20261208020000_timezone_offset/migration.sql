-- The restaurant's timezone stops being an IANA name and becomes the number of
-- minutes east of UTC the owner sets. Existing rows are converted once, here.
ALTER TABLE "Restaurant" ADD COLUMN "timezoneOffsetMinutes" INTEGER NOT NULL DEFAULT 120;

UPDATE "Restaurant" SET "timezoneOffsetMinutes" = CASE "timezone"
  WHEN 'Africa/Cairo'      THEN 120
  WHEN 'Africa/Tunis'      THEN 60
  WHEN 'Africa/Algiers'    THEN 60
  WHEN 'Africa/Casablanca' THEN 60
  WHEN 'Asia/Riyadh'       THEN 180
  WHEN 'Asia/Kuwait'       THEN 180
  WHEN 'Asia/Qatar'        THEN 180
  WHEN 'Asia/Bahrain'      THEN 180
  WHEN 'Asia/Amman'        THEN 180
  WHEN 'Asia/Beirut'       THEN 120
  WHEN 'Asia/Dubai'        THEN 240
  WHEN 'Asia/Muscat'       THEN 240
  WHEN 'Europe/London'     THEN 0
  WHEN 'Europe/Paris'      THEN 60
  WHEN 'UTC'               THEN 0
  WHEN 'America/New_York'  THEN -300
  ELSE 120
END;

ALTER TABLE "Restaurant" DROP COLUMN "timezone";

-- A shift keeps the offset it opened under, like its currency.
ALTER TABLE "Shift" ADD COLUMN "timezoneOffsetMinutes" INTEGER;
