/**
 * The permission actions the platform console understands.
 *
 * A permission is a free-form string on a PlatformPermission row; this list is
 * the menu the roles screen offers and the set PATCH /admin/roles/:id validates
 * against. Nothing here is granted by default - a role only holds what someone
 * put on it, including the superadmin role.
 */
export const ADMIN_PERMISSIONS = [
  'restaurants.read',
  'restaurants.suspend',
  'users.read',
  'audit.read',
  'coupons.manage',
  'admins.manage',
  'plans.manage',
  // Restaurant log: the per-restaurant timeline of admin actions and system
  // events. Deliberately absent from every default role.
  'restaurants.log.view',
] as const;

export type AdminPermissionAction = (typeof ADMIN_PERMISSIONS)[number];

export function isKnownPermission(action: string): action is AdminPermissionAction {
  return (ADMIN_PERMISSIONS as readonly string[]).includes(action);
}
