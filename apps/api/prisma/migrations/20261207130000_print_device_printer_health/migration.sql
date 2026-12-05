ALTER TABLE "PrintDevice" ADD COLUMN "printerOk" BOOLEAN;
ALTER TABLE "PrintDevice" ADD COLUMN "printerCheckedAt" TIMESTAMPTZ;
ALTER TABLE "PrintDevice" ADD COLUMN "printerError" TEXT;
