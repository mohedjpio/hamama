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
