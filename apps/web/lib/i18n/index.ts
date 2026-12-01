import ar from './ar';
import en from './en';
import fr from './fr';

export * from './core';
import { LOCALES, Locale } from './core';
export const catalogs: Record<Locale, Record<string, unknown>> = { ar, en, fr };

/** Dot-path lookup ("nav.login") with fallback: locale -> ar -> the key itself. */
export function translate(locale: Locale, key: string): string {
  const read = (cat: Record<string, unknown>): unknown =>
    key.split('.').reduce<unknown>((node, part) => {
      if (node && typeof node === 'object') return (node as Record<string, unknown>)[part];
      return undefined;
    }, cat);
  const value = read(catalogs[locale]) ?? read(catalogs.ar);
  if (typeof value === 'string') return value;
  // Unmapped API error codes show the generic message, never a raw key.
  if (key.startsWith('errors.') && key !== 'errors.GENERIC') return translate(locale, 'errors.GENERIC');
  return key;
}

/** All leaf keys of a catalog, dot-joined. Used by the completeness test. */
export function catalogKeys(cat: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(cat).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' ? catalogKeys(v as Record<string, unknown>, path) : [path];
  });
}

/** Intl locale for numbers/currency. */
export function intlLocale(locale: string): string {
  return locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
}
