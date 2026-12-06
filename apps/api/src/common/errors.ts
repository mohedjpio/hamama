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
  /** A menu order is takeaway or delivery; a dine-in order comes from the table's QR token. */
  orderTypeNotAllowed: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'ORDER_TYPE_NOT_ALLOWED', 'This menu takes pickup and delivery orders only. A dine-in order is placed from the table QR.'),
  /** A logo must be a file this restaurant uploaded, or an absolute URL from the cloud driver. */
  logoNotOwned: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'LOGO_NOT_OWNED', 'That logo is not one of this restaurant\'s uploads. Upload it from this restaurant\'s settings.'),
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
  /** The till is closed: a counter order needs an open shift to belong to. */
  shiftClosedForOrders: () =>
    new ApiException(HttpStatus.CONFLICT, 'SHIFT_CLOSED_CANNOT_ORDER', 'The till is closed, so a counter order cannot be created. Open a shift first.'),
  /** The money of a closed shift is final: its collection method cannot be corrected. */
  orderShiftClosed: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_SHIFT_CLOSED', 'The shift this order belongs to is closed, so its money is final'),
  collectedMethodNotAllowed: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'COLLECTED_METHOD_NOT_ALLOWED', 'This order is already paid online; there is nothing to collect'),
  cancelPaidNeedsManager: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'CANCEL_PAID_NEEDS_MANAGER', 'A paid order can only be cancelled by a manager or the owner'),
  shiftPinNotSet: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'SHIFT_PIN_NOT_SET', 'The manager has not set a code for this account yet'),
  shiftPinInvalid: () =>
    new ApiException(HttpStatus.UNAUTHORIZED, 'SHIFT_PIN_INVALID', 'That code is not correct'),
  shiftPhoneMismatch: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'SHIFT_PHONE_MISMATCH', 'The phone does not match this account'),
  shiftAlreadyOpen: (who?: string) =>
    new ApiException(HttpStatus.CONFLICT, 'SHIFT_ALREADY_OPEN', who ? `A shift is already open for ${who}` : 'A shift is already open'),
  shiftNotOpen: () =>
    new ApiException(HttpStatus.CONFLICT, 'SHIFT_NOT_OPEN', 'This shift is already closed'),
  shiftNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'SHIFT_NOT_FOUND', 'Shift not found'),
  shiftNotYours: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'SHIFT_NOT_YOURS', 'This shift belongs to another cashier'),
  shiftHasUndelivered: (count: number) =>
    new ApiException(HttpStatus.CONFLICT, 'SHIFT_HAS_UNDELIVERED', `This shift still has ${count} undelivered order(s)`, { count }),
  orderAlreadyCollected: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_ALREADY_COLLECTED', 'The money for this order was already collected'),
  orderChangedUnderYou: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_CHANGED', 'The order changed while you were editing it. Reload it and try again.'),
  orderNotCash: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'ORDER_NOT_CASH', 'Only a cash order is collected at the counter'),
  editPasswordNotSet: () =>
    new ApiException(HttpStatus.CONFLICT, 'EDIT_PASSWORD_NOT_SET', 'No order edit password is set for this restaurant'),
  editPasswordRequired: () =>
    new ApiException(HttpStatus.FORBIDDEN, 'EDIT_PASSWORD_REQUIRED', 'This action needs the order edit password'),
  editPasswordInvalid: () =>
    new ApiException(HttpStatus.UNAUTHORIZED, 'EDIT_PASSWORD_INVALID', 'That order edit password is not correct'),
  printPairingInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'PRINT_PAIRING_INVALID', 'That pairing code is wrong or has expired'),
  printAgentUnauthorized: () =>
    new ApiException(HttpStatus.UNAUTHORIZED, 'PRINT_AGENT_UNAUTHORIZED', 'This print device is not paired or was removed'),
  tableNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'TABLE_NOT_FOUND', 'Table not found'),
  /** Two tables on the same floor cannot share a label; the QR sheet would be ambiguous. */
  tableNameTaken: () =>
    new ApiException(HttpStatus.CONFLICT, 'TABLE_NAME_TAKEN', 'Another table already has that name'),
  /** A table cannot be cleared while its party still owes money: that cash is the shift's. */
  tableOwesMoney: (amount: string, currency: string) =>
    new ApiException(HttpStatus.CONFLICT, 'TABLE_OWES_MONEY', `This table still owes ${amount} ${currency}. Collect it, then clear the table.`, { amount, currency }),
  printDeviceNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'PRINT_DEVICE_NOT_FOUND', 'Print device not found'),
  printJobNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'PRINT_JOB_NOT_FOUND', 'Print job not found'),
  printJobNotAvailable: () =>
    new ApiException(HttpStatus.CONFLICT, 'PRINT_JOB_NOT_AVAILABLE', 'That print job is not waiting to be claimed'),
  pinInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'PIN_INVALID', 'The code must be 4 to 8 digits'),
  courierFromListOnly: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'COURIER_FROM_LIST_ONLY', 'Pick the courier from the restaurant\'s couriers; name and phone cannot be typed'),
  courierLocked: () =>
    new ApiException(HttpStatus.CONFLICT, 'COURIER_LOCKED', 'The courier cannot be changed once the order is out for delivery'),
  orderNotAssignable: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_NOT_ASSIGNABLE', 'Only open delivery orders can be assigned to a courier'),
  courierAlreadyTaken: () =>
    new ApiException(HttpStatus.CONFLICT, 'COURIER_ALREADY_TAKEN', 'Another courier was put on this order at the same moment. Reload it.'),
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
  orderNotEditable: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_NOT_EDITABLE', 'A delivered or cancelled order is closed and cannot be edited'),
  orderEditMoneyLocked: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_EDIT_MONEY_LOCKED', 'The money for this order is already paid or collected, so its items, delivery and payment cannot change'),
  orderEditOnlinePayment: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_EDIT_ONLINE_PAYMENT', 'An order cannot be switched to online payment from the edit screen'),
  orderEditTypeOnTheWay: () =>
    new ApiException(HttpStatus.CONFLICT, 'ORDER_EDIT_TYPE_ON_THE_WAY', 'An order that is already out for delivery cannot be switched to pickup'),
  discountPresetNotFound: () =>
    new ApiException(HttpStatus.NOT_FOUND, 'DISCOUNT_PRESET_NOT_FOUND', 'That discount does not exist in this restaurant'),
  discountPresetInactive: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'DISCOUNT_PRESET_INACTIVE', 'That discount was deactivated and cannot be applied'),
  /** A discount has to be a real reduction: above zero, and never more than the bill. */
  orderDiscountInvalid: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'ORDER_DISCOUNT_INVALID', 'A discount must be more than zero: a fixed amount, or a percentage up to 100'),
  orderDiscountTooLarge: () =>
    new ApiException(HttpStatus.BAD_REQUEST, 'ORDER_DISCOUNT_TOO_LARGE', 'That discount is more than the order total'),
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
  // Public links (QR codes, printed URLs) must point at the real shop, never at localhost.
  publicBaseUnconfigured: () =>
    new ApiException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'PUBLIC_BASE_URL_UNCONFIGURED',
      'PUBLIC_WEB_BASE_URL is not set, so a public link would point at localhost. Set it to the public site URL before generating a QR or a printed link.',
    ),
  publicBaseLocal: (value: string) =>
    new ApiException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'PUBLIC_BASE_URL_LOCAL',
      `PUBLIC_WEB_BASE_URL is "${value}", a local address. Set it to the public site URL before generating a QR or a printed link.`,
    ),
  publicBaseInvalid: (value: string) =>
    new ApiException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'PUBLIC_BASE_URL_INVALID',
      `PUBLIC_WEB_BASE_URL is "${value}", which is not an absolute URL (expected something like https://menu.example.com).`,
    ),
};
