export function formatPrice(price: string | number, currency: string, locale: string): string {
  const n = typeof price === 'string' ? parseFloat(price) : price;
  try {
    return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
      style: 'currency',
      currency,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}
