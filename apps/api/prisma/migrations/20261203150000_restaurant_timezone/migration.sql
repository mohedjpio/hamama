-- IANA zone per restaurant; analytics day/hour buckets use it instead of UTC
ALTER TABLE "Restaurant" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'Africa/Cairo';
