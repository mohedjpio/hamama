import { HttpException, HttpStatus } from '@nestjs/common';

export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

export class ApiException extends HttpException {
  constructor(status: HttpStatus, code: string, message: string, details?: unknown) {
    const body: ApiErrorBody = { statusCode: status, code, message, ...(details !== undefined ? { details } : {}) };
    super(body, status);
  }
}

export const errors = {
  invalidCredentials: () =>
    new ApiException(HttpStatus.UNAUTHORIZED, 'AUTH_INVALID_CREDENTIALS', 'Invalid email or password'),
  refreshInvalid: () =>
    new ApiException(HttpStatus.UNAUTHORIZED, 'AUTH_REFRESH_INVALID', 'Refresh token is invalid or expired'),
  refreshReused: () =>
    new ApiException(HttpStatus.UNAUTHORIZED, 'AUTH_REFRESH_REUSED', 'Refresh token reuse detected; session revoked'),
  tokenInvalid: (kind: string) =>
    new ApiException(HttpStatus.BAD_REQUEST, `${kind}_TOKEN_INVALID`, 'The token is invalid or has expired'),
  restaurantNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found'),
  restaurantClosed: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'RESTAURANT_CLOSED', 'Restaurant is not accepting orders right now'),
  forbiddenRole: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN_ROLE', 'You do not have the required role for this action'),
  staffDisabled: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'STAFF_DISABLED_BY_PLAN', 'Staff accounts are not included in the restaurant plan. Ask the owner to upgrade.'),
  courierLimitReached: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'COURIER_LIMIT_REACHED', 'Your plan has no room for more courier accounts'),
  courierInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'COURIER_INVALID', 'This user is not a courier of this restaurant'),
  collectedMethodRequired: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'COLLECTED_METHOD_REQUIRED', 'Say how the cash was collected before marking the order delivered'),
  collectedMethodNotAllowed: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'COLLECTED_METHOD_NOT_ALLOWED', 'This order is already paid online; there is nothing to collect'),
  orderNotAssignable: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_NOT_ASSIGNABLE', 'Only open delivery orders can be assigned to a courier'),
  inviteInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'INVITE_INVALID', 'This invitation is invalid, expired or already used'),
  inviteRoleTaken: () =>
    new ApiException(HttpStatus.CONFLICT, 'STAFF_ROLE_TAKEN', 'This role already has an account or a pending invitation'),
  inviteLoginRequired: () =>
    new ApiException(HttpStatus.CONFLICT, 'INVITE_LOGIN_REQUIRED', 'An account with this email exists. Log in, then accept the invitation'),
  lastOwner: () =>
    new ApiException(HttpStatus.CONFLICT, 'LAST_OWNER', 'The last owner cannot be removed or demoted'),
  slugTaken: () =>
    new ApiException(HttpStatus.CONFLICT, 'SLUG_TAKEN', 'This slug is already in use'),
  slugInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'SLUG_INVALID', 'This slug is not available'),
  memberNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'MEMBER_NOT_FOUND', 'Membership not found'),
  memberExists: () =>
    new ApiException(HttpStatus.CONFLICT, 'MEMBER_EXISTS', 'This user is already a member'),
  planNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'PLAN_NOT_FOUND', 'Plan not found'),
  userNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'No account with that email'),
  menuNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'MENU_NOT_FOUND', 'Menu not found'),
  categoryNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'CATEGORY_NOT_FOUND', 'Category not found'),
  productNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'PRODUCT_NOT_FOUND', 'Product not found'),
  variantNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'VARIANT_NOT_FOUND', 'Variant not found'),
  modifierGroupNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'MODIFIER_GROUP_NOT_FOUND', 'Modifier group not found'),
  modifierOptionNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'MODIFIER_OPTION_NOT_FOUND', 'Modifier option not found'),
  themeNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'THEME_NOT_FOUND', 'Theme not found'),
  publicMenuNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'PUBLIC_MENU_NOT_FOUND', 'No published menu for this restaurant'),
  deliveryZoneNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'DELIVERY_ZONE_NOT_FOUND', 'Delivery zone not found'),
  deliveryZoneRequired: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'DELIVERY_ZONE_REQUIRED', 'A delivery zone is required for delivery orders'),
  deliveryZoneInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'DELIVERY_ZONE_INVALID', 'The selected delivery zone is not available'),
  minOrderNotMet: (min: string) =>
    new ApiException(HttpStatus.BAD_REQUEST, 'MIN_ORDER_NOT_MET', 'The order subtotal is below the minimum for this delivery zone', { min }),
  forbiddenSubscription: (code: string, message: string) =>
    new ApiException(HttpStatus.FORBIDDEN, code, message),
  paymentFailed: (code: string, message: string) =>
    new ApiException(HttpStatus.BAD_REQUEST, code, message),
  orderNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found'),
  tooMany: () =>
    new ApiException(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', 'Too many attempts. Try again later.'),
  emailMonthlyLimit: () =>
    new ApiException(
      HttpStatus.TOO_MANY_REQUESTS,
      'EMAIL_MONTHLY_LIMIT',
      'Monthly limit for password emails reached (10 per month). Try again next month or contact support.',
    ),
  badRequest: (code: string, message: string) =>
    new ApiException(HttpStatus.BAD_REQUEST, code, message),
  platformAdminRequired: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'PLATFORM_ADMIN_REQUIRED', 'Platform administrator access required'),
};
