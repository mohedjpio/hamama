-- Invoice remembers which coupon it used (nullable, no FK: invoices outlive coupon edits)
ALTER TABLE "Invoice" ADD COLUMN "couponId" UUID;
