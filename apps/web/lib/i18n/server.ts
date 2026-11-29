import { cookies } from 'next/headers';
import { isLocale, LOCALE_COOKIE, Locale } from './index';

/** The visitor's chosen UI language (cookie), defaulting to Arabic. */
export async function getServerLocale(): Promise<Locale> {
  const store = await cookies();
  const value = store.get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : 'ar';
}
