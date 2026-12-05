-- Optimistic lock for orders. The default backfills every existing row at 0 in
-- one pass, and new rows start at 0 without the writer naming it.
ALTER TABLE "Order" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
