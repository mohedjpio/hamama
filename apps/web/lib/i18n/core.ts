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

/** Dot-path lookup in ONE catalog. Returns undefined when missing. */
export function lookup(cat: Record<string, unknown>, key: string): string | undefined {
  const v = key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), cat);
  return typeof v === 'string' ? v : undefined;
}

/** Intl locale for numbers/currency. */
export function intlLocale(locale: string): string {
  return locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
}
