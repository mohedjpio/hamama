'use client';
import Link from 'next/link';
import { useI18n } from '../I18n';
import { HOME, Role, sectionHref } from '../../lib/roles';

/**
 * What a role sees when it opens a section it may not have. Rendered by the
 * server layout for a direct request, and by the shell for a client-side
 * navigation, so both paths show the same thing.
 */
export default function NotAllowed({ role, restaurantId }: { role: Role; restaurantId: string }) {
  const { t } = useI18n();
  return (
    <div className="staff-disabled" role="alert" data-testid="not-allowed">
      <h2>{t('notAllowed.title')}</h2>
      <p>{t('notAllowed.body')}</p>
      <Link href={sectionHref(restaurantId, HOME[role])} className="btn btn-primary">
        {t('notAllowed.back')}
      </Link>
    </div>
  );
}
