'use client';
import { useState } from 'react';
import { useI18n } from './I18n';
import LanguageSwitcher from './LanguageSwitcher';
import { BrandMark } from './Brand';

export default function Nav() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const links = (
    <>
      <a href="/features" onClick={() => setOpen(false)}>{t('nav.features')}</a>
      <a href="/pricing" onClick={() => setOpen(false)}>{t('nav.pricing')}</a>
      <a href="/faq" onClick={() => setOpen(false)}>{t('nav.faq')}</a>
      <a href="/contact" onClick={() => setOpen(false)}>{t('nav.contact')}</a>
    </>
  );
  return (
    <header className="nav-wrap">
      <nav className="nav">
        <a href="/" className="brand">
          <BrandMark size={30} className="brand-logo" />
          {t('nav.brand')}
        </a>
        <span className="nav-links">{links}</span>
        <span className="spacer" />
        <LanguageSwitcher compact />
        <a href="/login" className="nav-login">{t('nav.login')}</a>
        <a href="/register" className="btn btn-primary nav-cta">{t('nav.startFree')}</a>
        <button type="button" className="nav-burger" aria-label={t('nav.menu')}
          aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h10" />}
          </svg>
        </button>
      </nav>
      {open && (
        <div className="nav-mobile">
          {links}
          <a href="/login" onClick={() => setOpen(false)}>{t('nav.login')}</a>
        </div>
      )}
    </header>
  );
}
