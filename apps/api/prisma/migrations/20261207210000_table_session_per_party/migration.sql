-- A table can now seat two parties inside one shift: the session closes when
-- every order on the table is settled or cancelled, and the next guest opens a
-- new one. So the old one-session-per-table-per-shift rule becomes
-- one-OPEN-session-per-table-per-shift.
DROP INDEX IF EXISTS "TableSession_tableId_shiftId_key";

CREATE UNIQUE INDEX "TableSession_one_open_per_table_shift"
  ON "TableSession"("tableId", "shiftId") WHERE "closedAt" IS NULL;
