-- Cashier shifts: a shift is opened by the cashier with his personal code and
-- stays open until he closes it. One open shift per restaurant, enforced by a
-- partial unique index so two devices cannot both open one.

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('OPEN', 'CLOSED');

-- AlterTable
ALTER TABLE "RestaurantMember" ADD COLUMN "pinHash" TEXT;

-- CreateTable
CREATE TABLE "Shift" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ,
    "openingCash" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "countedCash" DECIMAL(12,2),
    "closedByUserId" UUID,
    "closeNote" TEXT,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Shift_restaurantId_status_idx" ON "Shift"("restaurantId", "status");
CREATE INDEX "Shift_restaurantId_openedAt_idx" ON "Shift"("restaurantId", "openedAt");

-- One open shift per restaurant, and one open shift per cashier.
CREATE UNIQUE INDEX "Shift_one_open_per_restaurant" ON "Shift"("restaurantId") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "Shift_one_open_per_user" ON "Shift"("userId") WHERE "status" = 'OPEN';

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The table session points at a shift; the sessions migration runs before this
-- one, so its shift foreign key lands here now that "Shift" exists. Guarded so a
-- database that already carries the constraint is untouched.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'TableSession_shiftId_fkey'
  ) THEN
    ALTER TABLE "TableSession" ADD CONSTRAINT "TableSession_shiftId_fkey"
      FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
