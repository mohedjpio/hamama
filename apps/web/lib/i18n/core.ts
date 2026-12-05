// Catalog-free i18n helpers: safe to import from client code without pulling every language in.
export const LOCALES = ['ar', 'en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_COOKIE = 'menusaas_locale';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function dirOf(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

const reported = new Set<string>();

/**
 * Dot-path lookup in ONE catalog. Returns undefined when missing, and says so
 * once per key in development: a missing translation used to ship as a blank
 * line with nothing pointing at the cause.
 */
export function lookup(cat: Record<string, unknown>, key: string): string | undefined {
  const v = key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), cat);
  if (typeof v === 'string') return v;
  if (process.env.NODE_ENV !== 'production' && !reported.has(key)) {
    reported.add(key);
    // eslint-disable-next-line no-console
    console.warn(`[i18n] missing translation: ${key}`);
  }
  return undefined;
}

/** Intl locale for numbers/currency. */
export function intlLocale(locale: string): string {
  return locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
}
