/**
 * The currencies an owner can pick for a restaurant, as ISO 4217 codes.
 *
 * One list, deliberately short: a currency that is not here cannot be set. The
 * Arabic pound sign is EGP-only (see printing/receipt.ts money()), so a
 * restaurant on any other code prints the code itself rather than ج.م.
 */
export const SUPPORTED_CURRENCIES = [
  'EGP', 'SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'JOD', 'MAD', 'USD', 'EUR', 'GBP',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const DEFAULT_CURRENCY: SupportedCurrency = 'EGP';

export const isSupportedCurrency = (value: unknown): value is SupportedCurrency =>
  typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
