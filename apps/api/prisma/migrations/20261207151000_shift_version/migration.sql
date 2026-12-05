-- Same optimistic lock on shifts: a close names the version it read.
ALTER TABLE "Shift" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
