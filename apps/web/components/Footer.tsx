'use client';
import { useI18n } from './I18n';
import Copyright from './Copyright';
import Social from './Social';

export default function Footer() {
  const { t } = useI18n();
  return (
    <footer className="footer">
      <div className="container">
        <span className="footer-brand">
          <strong style={{ color: 'var(--ink)' }}>{t('nav.brand')}</strong>
          <span className="footer-tagline">{t('nav.tagline')}</span>
        </span>
        <a href="/features">{t('nav.features')}</a>
        <a href="/pricing">{t('nav.pricing')}</a>
        <a href="/faq">{t('nav.faq')}</a>
        <a href="/contact">{t('nav.contact')}</a>
        <span style={{ flex: 1 }} />
        <Social />
        <span>{t('footer.madeIn')}</span>
      </div>
      <div className="container" style={{ marginTop: '0.9rem' }}><Copyright /></div>
    </footer>
  );
}
