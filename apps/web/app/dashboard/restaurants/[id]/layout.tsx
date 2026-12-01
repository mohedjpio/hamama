'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, usePathname } from 'next/navigation';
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
  const [meta, setMeta] = useState<{ name: string; slug: string } | null>(null);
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
    apiFetch<{ name: string; slug: string }>(`/restaurants/${restaurantId}`, { token: tk })
      .then(setMeta).catch(() => {});
  }, [restaurantId]);

  const active = pathname.endsWith('/overview') ? 'overview'
    : pathname.endsWith('/orders') ? 'orders'
    : pathname.endsWith('/analytics') ? 'analytics' : 'menu';

  const ctx = useMemo(() => ({ search, setSearch: setSearchStable, setSearchEnabled }), [search, setSearchStable, setSearchEnabled]);

  if (!ready) return null;
  return (
    <OwnerShellCtx.Provider value={ctx}>
      <OwnerShell restaurantId={restaurantId} restaurantName={meta?.name ?? ''} slug={meta?.slug ?? ''}
        active={active} pathKey={pathname}
        searchValue={searchOn ? search : undefined} onSearch={searchOn ? setSearchStable : undefined}>
        {children}
      </OwnerShell>
    </OwnerShellCtx.Provider>
  );
}
