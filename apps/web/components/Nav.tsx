'use client';
import { useI18n } from './I18n';
import LanguageSwitcher from './LanguageSwitcher';

export default function Nav() {
  const { t } = useI18n();
  return (
    <nav className="nav">
      <a href="/" className="brand">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" stroke="#c14e1d" strokeWidth="1.5" />
          <path d="M8 9h8M8 13h8M8 17h5" stroke="#c14e1d" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        {t('nav.brand')}
      </a>
      <span className="nav-links">
        <a href="/features">{t('nav.features')}</a>
        <a href="/pricing">{t('nav.pricing')}</a>
        <a href="/faq">{t('nav.faq')}</a>
        <a href="/contact">{t('nav.contact')}</a>
      </span>
      <span className="spacer" />
      <LanguageSwitcher compact />
      <a href="/login">{t('nav.login')}</a>
      <a href="/register" className="btn btn-primary" style={{ padding: '0.45rem 1rem' }}>{t('nav.startFree')}</a>
    </nav>
  );
}
