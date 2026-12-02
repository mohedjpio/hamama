-- Plan management is a new admin permission. Existing roles that can manage admins get it, so current super admins keep full control.
INSERT INTO "PlatformPermission" ("id", "roleId", "action")
SELECT gen_random_uuid(), "roleId", 'plans.manage'
FROM "PlatformPermission" WHERE "action" = 'admins.manage'
ON CONFLICT ("roleId", "action") DO NOTHING;
