'use client';
import { createContext, useContext } from 'react';
import { isLocale, LOCALE_COOKIE, Locale, translate } from '../lib/i18n';

interface I18nCtx {
  locale: Locale;
  t: (key: string) => string;
}

const Ctx = createContext<I18nCtx>({ locale: 'ar', t: (k) => translate('ar', k) });

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <Ctx.Provider value={{ locale, t: (k) => translate(locale, k) }}>{children}</Ctx.Provider>;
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
