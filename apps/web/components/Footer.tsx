'use client';
import { useI18n } from './I18n';

export default function Footer() {
  const { t } = useI18n();
  return (
    <footer className="footer">
      <div className="container">
        <strong style={{ color: 'var(--ink)' }}>{t('nav.brand')}</strong>
        <a href="/features">{t('nav.features')}</a>
        <a href="/pricing">{t('nav.pricing')}</a>
        <a href="/faq">{t('nav.faq')}</a>
        <a href="/contact">{t('nav.contact')}</a>
        <span style={{ flex: 1 }} />
        <span>{t('footer.madeIn')}</span>
      </div>
    </footer>
  );
}
