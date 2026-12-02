'use client';
import { createContext, useContext } from 'react';
import { isLocale, LOCALE_COOKIE, Locale, lookup } from '../lib/i18n/core';

interface I18nCtx {
  locale: Locale;
  t: (key: string) => string;
  catalog: Record<string, unknown>;
}

function make(locale: Locale, catalog: Record<string, unknown>): I18nCtx {
  const t = (key: string): string => {
    const v = lookup(catalog, key);
    if (v !== undefined) return v;
    if (key.startsWith('errors.') && key !== 'errors.GENERIC') return t('errors.GENERIC');
    return key;
  };
  return { locale, t, catalog };
}

const Ctx = createContext<I18nCtx>({ locale: 'ar', t: (k) => k, catalog: {} });

/** The server passes ONLY the active language's catalog, so the client bundle carries no other language. */
export function I18nProvider({ locale, catalog, children }: { locale: Locale; catalog: Record<string, unknown>; children: React.ReactNode }) {
  return <Ctx.Provider value={make(locale, catalog)}>{children}</Ctx.Provider>;
}
export function useI18n(): I18nCtx {
  return useContext(Ctx);
}

/** Read the locale cookie client-side (for components outside the provider tree). */
export function clientLocale(): Locale {
  if (typeof document === 'undefined') return 'ar';
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]+)`));
  return match && isLocale(decodeURIComponent(match[1])) ? (decodeURIComponent(match[1]) as Locale) : 'ar';
}

export function setClientLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${365 * 24 * 3600}; samesite=lax`;
  try { localStorage.setItem(LOCALE_COOKIE, locale); } catch { /* private mode */ }
}
