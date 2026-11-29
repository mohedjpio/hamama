import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const RESTAURANT_ROLES_KEY = 'restaurantRoles';
export const RestaurantRoles = (...roles: RestaurantRole[]) =>
  SetMetadata(RESTAURANT_ROLES_KEY, roles);

export interface AuthUser {
  id: string;
  email: string;
}

export interface MembershipInfo {
  restaurantId: string;
  userId: string;
  role: RestaurantRole;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    return ctx.switchToHttp().getRequest().user;
  },
);

export const CurrentMembership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): MembershipInfo => {
    return ctx.switchToHttp().getRequest().membership;
  },
);

export const ADMIN_PERMISSION_KEY = 'adminPermission';
/** Requires the platform admin's role to hold this permission action. */
export const AdminPermission = (action: string) => SetMetadata(ADMIN_PERMISSION_KEY, action);
