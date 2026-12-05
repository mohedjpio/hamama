'use client';
import { useI18n } from './I18n';

/** One-line copyright notice, shared by the footer, dashboard and admin. */
export default function Copyright({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <p className={className ? `copyright ${className}` : 'copyright'} suppressHydrationWarning>
      {t('footer.copyright').replace('{year}', String(new Date().getFullYear()))}
    </p>
  );
}
