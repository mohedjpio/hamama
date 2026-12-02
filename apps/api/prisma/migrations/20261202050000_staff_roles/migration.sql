-- Staff roles: OWNER / MANAGER / CASHIER / KITCHEN (STAFF becomes CASHIER),
-- email invites, one account per staff role, plan flag for staff accounts.
CREATE TYPE "RestaurantRole_new" AS ENUM ('OWNER', 'MANAGER', 'CASHIER', 'KITCHEN');
ALTER TABLE "RestaurantMember" ALTER COLUMN "role" TYPE "RestaurantRole_new"
  USING (CASE "role"::text WHEN 'STAFF' THEN 'CASHIER' ELSE "role"::text END)::"RestaurantRole_new";
DROP TYPE "RestaurantRole";
ALTER TYPE "RestaurantRole_new" RENAME TO "RestaurantRole";

-- Exactly one account per staff role per restaurant (owners are unconstrained).
-- Fails loudly if existing data already has two members with the same staff role.
CREATE UNIQUE INDEX "RestaurantMember_one_per_staff_role"
  ON "RestaurantMember"("restaurantId", "role") WHERE "role" <> 'OWNER';

ALTER TABLE "Plan" ADD COLUMN "staffAccounts" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Plan" SET "staffAccounts" = true WHERE "code" = 'pro';

CREATE TABLE "StaffInvite" (
  "id" UUID NOT NULL,
  "restaurantId" UUID NOT NULL,
  "email" CITEXT NOT NULL,
  "role" "RestaurantRole" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "invitedById" UUID,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "acceptedAt" TIMESTAMPTZ,
  "revokedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "StaffInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffInvite_tokenHash_key" ON "StaffInvite"("tokenHash");
CREATE INDEX "StaffInvite_restaurantId_role_idx" ON "StaffInvite"("restaurantId", "role");
CREATE INDEX "StaffInvite_email_idx" ON "StaffInvite"("email");
ALTER TABLE "StaffInvite" ADD CONSTRAINT "StaffInvite_restaurantId_fkey"
  FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StaffInvite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StaffInvite" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "StaffInvite"
  USING ("restaurantId" = app_tenant_id()) WITH CHECK ("restaurantId" = app_tenant_id());
