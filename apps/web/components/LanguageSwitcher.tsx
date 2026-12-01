'use client';
import { useI18n, setClientLocale } from './I18n';
import { LOCALES } from '../lib/i18n/core';

const LABELS: Record<string, string> = { ar: 'عربي', en: 'EN', fr: 'FR' };

/** Site-wide language switcher. Persists a cookie and reloads so server
 *  components re-render in the new language. */
export default function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale } = useI18n();
  return (
    <span role="group" aria-label="Language" style={{ display: 'inline-flex', gap: 2 }}>
      {LOCALES.map((l) => (
        <button
          key={l}
          onClick={() => { setClientLocale(l); window.location.reload(); }}
          aria-pressed={locale === l}
          style={{
            border: 'none', background: 'none', cursor: 'pointer',
            padding: compact ? '0.2rem 0.4rem' : '0.3rem 0.5rem',
            fontSize: '0.85rem', borderRadius: 6,
            fontWeight: locale === l ? 700 : 400,
            color: 'inherit', opacity: locale === l ? 1 : 0.78,
            textDecoration: locale === l ? 'underline' : 'none',
            textUnderlineOffset: 4,
          }}
        >
          {LABELS[l]}
        </button>
      ))}
    </span>
  );
}
