-- One open session per table, not one per table per shift. A party that stays
-- through a shift change keeps one bill; the session is stamped with the shift
-- that was open when it opened, for the record only.
--
-- A database written before this migration could hold two open sessions on one
-- table. Repair it first, deterministically: keep the newest open session per
-- table and close the older ones, recording why.
ALTER TABLE "TableSession" ADD COLUMN "closeReason" TEXT;

UPDATE "TableSession" AS s
SET "closedAt" = now(), "closeReason" = 'merged_into_newer_session'
WHERE s."closedAt" IS NULL
  AND EXISTS (
    SELECT 1 FROM "TableSession" AS n
    WHERE n."tableId" = s."tableId"
      AND n."closedAt" IS NULL
      AND (n."openedAt", n."id") > (s."openedAt", s."id")
  );

DROP INDEX IF EXISTS "TableSession_one_open_per_table_shift";

CREATE UNIQUE INDEX "TableSession_one_open_per_table"
  ON "TableSession"("tableId") WHERE "closedAt" IS NULL;
