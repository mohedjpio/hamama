import { intlLocale } from './i18n';

export function formatPrice(price: string | number, currency: string, locale: string): string {
  const n = typeof price === 'string' ? parseFloat(price) : price;
  // Whole amounts render without decimals (120 ج.م. not 120.00 ج.م.);
  // fractions keep two places.
  const hasFraction = Math.round(n * 100) % 100 !== 0;
  try {
    return new Intl.NumberFormat(intlLocale(locale), {
      style: 'currency',
      currency,
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${hasFraction ? n.toFixed(2) : n} ${currency}`;
  }
}

/**
 * Split a formatted price into number and currency symbol, so UIs can style
 * the symbol smaller and apart from the digits (a ج.م. flush against digits
 * reads as an extra digit at small sizes).
 */
export function formatPriceParts(price: string | number, currency: string, locale: string): { num: string; sym: string } {
  const n = typeof price === 'string' ? parseFloat(price) : price;
  const hasFraction = Math.round(n * 100) % 100 !== 0;
  try {
    const parts = new Intl.NumberFormat(intlLocale(locale), {
      style: 'currency',
      currency,
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2,
    }).formatToParts(n);
    const sym = parts.find((p) => p.type === 'currency')?.value ?? currency;
    const num = parts.filter((p) => p.type !== 'currency' && p.type !== 'literal').map((p) => p.value).join('').trim();
    return { num, sym };
  } catch {
    return { num: hasFraction ? n.toFixed(2) : String(n), sym: currency };
  }
}
