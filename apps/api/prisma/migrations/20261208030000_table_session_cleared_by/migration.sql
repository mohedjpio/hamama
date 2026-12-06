-- Clearing a table closes the party's session; the shift log says who did it.
ALTER TABLE "TableSession" ADD COLUMN "closedByUserId" UUID;

ALTER TABLE "TableSession"
  ADD CONSTRAINT "TableSession_closedByUserId_fkey"
  FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
