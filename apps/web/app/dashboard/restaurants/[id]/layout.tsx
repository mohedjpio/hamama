'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { HOME, SECTIONS, Role, isRole, sectionHref, sectionOf } from '../../../../lib/roles';
import { useI18n } from '../../../../components/I18n';
import OwnerShell from '../../../../components/owner/OwnerShell';
import { OwnerShellCtx } from '../../../../components/owner/ShellContext';
import { apiFetch } from '../../../../lib/api';

/**
 * One persistent owner shell for every page of a restaurant (builder,
 * overview, orders, analytics). It stays mounted across navigation so the
 * sidebar, header and splash never remount or re-animate; only the page
 * content (keyed by path inside the shell) transitions.
 */
export default function RestaurantLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id: string }>();
  const pathname = usePathname() ?? '';
  const restaurantId = params.id;
  const router = useRouter();
  const { t } = useI18n();
  const [meta, setMeta] = useState<{ name: string; slug: string } | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [disabled, setDisabled] = useState(false);
  // client-only shell: it reads localStorage/sessionStorage in its initial state, so mount after hydration
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [search, setSearch] = useState('');
  const [searchOn, setSearchOn] = useState(false);
  const setSearchEnabled = useCallback((on: boolean) => setSearchOn(on), []);
  const setSearchStable = useCallback((q: string) => setSearch(q), []);

  useEffect(() => {
    const tk = localStorage.getItem('accessToken');
    if (!tk) return;
    apiFetch<{ role: string; restaurant: { id: string; name?: string; slug?: string } }[]>('/restaurants', { token: tk })
      .then((list) => {
        const mine = list.find((m) => m.restaurant.id === restaurantId);
        if (!mine || !isRole(mine.role)) { router.replace('/dashboard'); return; }
        setRole(mine.role);
        // The courier cannot read the restaurant record (403): take the name from the membership list instead.
        if (mine.role === 'COURIER') {
          setMeta({ name: mine.restaurant.name ?? '', slug: mine.restaurant.slug ?? '' });
          return;
        }
        return apiFetch<{ name: string; slug: string }>(`/restaurants/${restaurantId}`, { token: tk })
          .then(setMeta).catch((e) => { if ((e as { code?: string }).code === 'STAFF_DISABLED_BY_PLAN') setDisabled(true); });
      }).catch(() => {});
  }, [restaurantId, router]);

  const section = sectionOf(pathname);
  const allowed = role ? SECTIONS[role].includes(section) : false;

  const active = section;

  const ctx = useMemo(() => ({ search, setSearch: setSearchStable, setSearchEnabled }), [search, setSearchStable, setSearchEnabled]);

  if (!ready) return null;
  return (
    <OwnerShellCtx.Provider value={ctx}>
      <OwnerShell restaurantId={restaurantId} restaurantName={meta?.name ?? ''} slug={meta?.slug ?? ''}
        active={active} pathKey={pathname} role={role}
        searchValue={searchOn ? search : undefined} onSearch={searchOn ? setSearchStable : undefined}>
        {disabled ? (
          <div className="staff-disabled" role="alert">
            <h2>{t('disabled.title')}</h2>
            <p>{t('disabled.body')}</p>
          </div>
        ) : role && !allowed ? (
          <div className="staff-disabled" role="alert" data-testid="not-allowed">
            <h2>{t('notAllowed.title')}</h2>
            <p>{t('notAllowed.body')}</p>
            <Link href={sectionHref(restaurantId, HOME[role])} className="btn btn-primary">{t('notAllowed.back')}</Link>
          </div>
        ) : allowed ? children : null}
      </OwnerShell>
    </OwnerShellCtx.Provider>
  );
}
