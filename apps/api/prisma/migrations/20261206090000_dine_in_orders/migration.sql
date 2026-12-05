-- Dine-in orders (part 1 of the tables feature): a third order type and the
-- table label a dine-in order carries.
--
-- This migration was applied to the development database on 2026-12-06 while the
-- work was paused, but its file never landed in the tree, so the test database
-- and every fresh environment were missing both objects. Recreated here so the
-- migration history, the schema and both databases agree. Every statement is
-- idempotent, so applying it to a database that already has them is a no-op.

ALTER TYPE "OrderType" ADD VALUE IF NOT EXISTS 'DINE_IN';

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "tableLabel" TEXT;
