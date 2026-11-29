import { LOCALES, catalogs, catalogKeys, dirOf, translate, intlLocale, isLocale } from '../../../web/lib/i18n';
import { formatPrice } from '../../../web/lib/format';

describe('i18n catalogs', () => {
  const arKeys = catalogKeys(catalogs.ar).sort();

  it.each(LOCALES.filter((l) => l !== 'ar'))('%s has exactly the same keys as ar', (l) => {
    const keys = catalogKeys(catalogs[l]).sort();
    expect(arKeys.filter((k) => !keys.includes(k))).toEqual([]);
    expect(keys.filter((k) => !arKeys.includes(k))).toEqual([]);
  });

  it.each(LOCALES)('%s has no empty strings', (l) => {
    const empty = catalogKeys(catalogs[l]).filter((k) => translate(l, k).trim() === '');
    expect(empty).toEqual([]);
  });

  it('pipe-joined lists have the same length in every language', () => {
    for (const k of arKeys) {
      const n = translate('ar', k).split('|').length;
      if (n > 1) for (const l of LOCALES) expect([k, translate(l, k).split('|').length]).toEqual([k, n]);
    }
  });

  it('has an error message for every API error code the web maps', () => {
    for (const code of ['AUTH_INVALID_CREDENTIALS', 'EMAIL_MONTHLY_LIMIT', 'STORAGE_QUOTA_EXCEEDED', 'GENERIC']) {
      for (const l of LOCALES) expect(translate(l, `errors.${code}`)).not.toBe(`errors.${code}`);
    }
  });
});

describe('translate fallback', () => {
  it('returns the locale string when present', () => {
    expect(translate('fr', 'nav.login')).not.toBe(translate('ar', 'nav.login'));
  });
  it('falls back to the key for unknown keys', () => {
    expect(translate('en', 'no.such.key')).toBe('no.such.key');
  });
  it('falls back to Arabic when a locale lacks a key', () => {
    const saved = (catalogs.fr as any).nav.login;
    delete (catalogs.fr as any).nav.login;
    try {
      expect(translate('fr', 'nav.login')).toBe(translate('ar', 'nav.login'));
    } finally {
      (catalogs.fr as any).nav.login = saved;
    }
  });
});

describe('direction and number formatting', () => {
  it('ar is rtl, en and fr are ltr', () => {
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('en')).toBe('ltr');
    expect(dirOf('fr')).toBe('ltr');
  });
  it('validates locales', () => {
    expect(isLocale('fr')).toBe(true);
    expect(isLocale('de')).toBe(false);
  });
  it('maps to Intl locales', () => {
    expect([intlLocale('ar'), intlLocale('en'), intlLocale('fr')]).toEqual(['ar-EG', 'en-US', 'fr-FR']);
  });
  it('formats currency per locale', () => {
    const ar = formatPrice('120', 'EGP', 'ar');
    const en = formatPrice('120', 'EGP', 'en');
    const fr = formatPrice('1234.5', 'EGP', 'fr');
    expect(ar).toMatch(/[\u0660-\u0669]/); // Arabic-Indic digits
    expect(en).toMatch(/120/);
    expect(en).toMatch(/EGP/);
    expect(fr).toMatch(/1\s?234,50/); // French decimal comma
  });
});

describe('public menu name fallback (renderer rules)', () => {
  // Mirror of pName in MenuRenderer: fr -> en -> ar
  const pick = (lang: string, ar: string, en?: string | null, fr?: string | null) =>
    lang === 'fr' ? fr ?? en ?? ar : lang === 'ar' ? ar : en ?? ar;
  it('uses fr when present', () => expect(pick('fr', 'كباب', 'Kebab', 'Kebab grillé')).toBe('Kebab grillé'));
  it('fr falls back to en', () => expect(pick('fr', 'كباب', 'Kebab', null)).toBe('Kebab'));
  it('fr falls back to ar when nothing else', () => expect(pick('fr', 'كباب', null, null)).toBe('كباب'));
  it('en falls back to ar', () => expect(pick('en', 'كباب', null, 'x')).toBe('كباب'));
});

describe('unmapped error codes', () => {
  it('fall back to the generic message in every language', () => {
    for (const l of LOCALES) expect(translate(l, 'errors.SOME_NEW_CODE')).toBe(translate(l, 'errors.GENERIC'));
  });
});
