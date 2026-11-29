-- Customer online payment fields on orders (Paymob checkout).
CREATE TYPE "OrderPaymentMethod" AS ENUM ('CASH', 'ONLINE');
CREATE TYPE "OrderPaymentStatus" AS ENUM ('UNPAID', 'PENDING', 'PAID', 'FAILED');

ALTER TABLE "Order"
  ADD COLUMN "paymentMethod" "OrderPaymentMethod" NOT NULL DEFAULT 'CASH',
  ADD COLUMN "paymentStatus" "OrderPaymentStatus" NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN "paymentIntentionId" TEXT,
  ADD COLUMN "paidAt" TIMESTAMPTZ;
