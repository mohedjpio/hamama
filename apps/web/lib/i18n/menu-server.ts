import { catalogs } from './index';
import { pickMenuStrings, type MenuStrings } from './menu-strings';

/** Server only: the menu strings for one language, missing keys filled from Arabic. */
export function menuStringsFor(lang: 'ar' | 'en' | 'fr'): MenuStrings {
  return { ...pickMenuStrings(catalogs.ar), ...pickMenuStrings(catalogs[lang]) };
}
