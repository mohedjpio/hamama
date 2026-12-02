-- A redemption remembers the invoice it was made for, so a failed payment can release it.
ALTER TABLE "CouponRedemption" ADD COLUMN "invoiceId" UUID;
CREATE UNIQUE INDEX "CouponRedemption_invoiceId_key" ON "CouponRedemption"("invoiceId");
