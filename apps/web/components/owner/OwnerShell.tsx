'use client';
import { clearTokenCookie } from '../../lib/token-cookie';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useI18n } from '../I18n';
import LanguageSwitcher from '../LanguageSwitcher';
import { apiFetch } from '../../lib/api';
import DashSplash, { shouldSplash } from './DashSplash';
import { Role, SECTIONS, Section, sectionHref, sectionOf } from '../../lib/roles';
import PrintRunner from './PrintRunner';
import { BrandMark } from '../Brand';
import Copyright from '../Copyright';
import { OwnerShellCtx } from './ShellContext';
import NotAllowed from './NotAllowed';

/**
 * Dribbble-style owner shell: inline-start sidebar navigation + top header
 * (page title, search, restaurant switcher, language switcher, notifications
 * bell with the live new-order count, profile menu with logout).
 * RTL-aware: the sidebar sits on the inline-start side, so it flips to the
 * right in Arabic automatically.
 */

type NavKey = Section | 'none';

function Icon({ d }: { d: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  overview: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  orders: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-6 9 2 2 4-4',
  menu: 'M4 6h16M4 12h16M4 18h10',
  analytics: 'M18 20V10M12 20V4M6 20v-6',
  kitchen: 'M6 13.9V20h12v-6.1M4 9a4 4 0 0 1 4-4 4 4 0 0 1 8 0 4 4 0 0 1 4 4 3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z',
  team: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm14 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  billing: 'M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7zm0 3h20M6 15h4',
  restaurants: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
  preview: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zm11 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9m-4.3 13a2 2 0 0 1-3.4 0',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m16-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  chevron: 'M6 9l6 6 6-6',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z',
  collapse: 'M15 6l-6 6 6 6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9',
};

export interface Membership { role: string; restaurant: { id: string; name: string; slug: string } }

export default function OwnerShell({
  restaurantId, restaurantName, slug, active, children,
  pathKey, role, memberships: initialMemberships, email: initialEmail,
}: {
  restaurantId: string;
  restaurantName: string;
  slug: string;
  active: NavKey;
  children: React.ReactNode;
  pathKey?: string;
  role?: Role | null;
  /** Fetched on the server so the header has them in the first paint. */
  memberships?: Membership[];
  email?: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Session-only state, read after mount so the server render is deterministic.
  const [splash, setSplash] = useState(false);
  // the shell is persistent: once the opening has played, later page changes must not wait on it
  const [opening, setOpening] = useState(false);
  useEffect(() => { const s = shouldSplash(); setSplash(s); setOpening(s); }, []);
  useEffect(() => {
    if (!splash) return;
    const id = setTimeout(() => setOpening(false), 3600);
    return () => clearTimeout(id);
  }, [splash]);
  // The path is read here, on the client, not taken from a prop: a shared
  // server layout is not re-rendered when the browser navigates between
  // sibling pages, so anything it computed from the request would go stale.
  const pathname = usePathname() ?? '';
  const section: NavKey = pathname ? sectionOf(pathname) : active;
  const allowedNow = !role || SECTIONS[role].includes(section as Section);
  const firstPath = useRef(pathname);
  useEffect(() => { if (pathname !== firstPath.current) setOpening(false); }, [pathname]);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem('menusaas_sidebar_collapsed') === '1'); } catch { /* private mode */ } }, []);
  const toggleCollapsed = () => setCollapsed((c) => {
    try { localStorage.setItem('menusaas_sidebar_collapsed', c ? '0' : '1'); } catch { /* private mode */ }
    return !c;
  });
  // Header search: the page below the shell opts in through the context and
  // reads what the owner types here.
  const [search, setSearch] = useState('');
  const [searchOn, setSearchOn] = useState(false);
  const setSearchEnabled = useCallback((on: boolean) => setSearchOn(on), []);
  const setSearchStable = useCallback((q: string) => setSearch(q), []);
  const ctx = useMemo(() => ({ search, setSearch: setSearchStable, setSearchEnabled }),
    [search, setSearchStable, setSearchEnabled]);
  const [sq, setSq] = useState('');
  const sideInput = useRef<HTMLInputElement | null>(null);
  const [menuOpen, setMenuOpen] = useState<'none' | 'restaurants' | 'profile'>('none');
  const [memberships, setMemberships] = useState<Membership[]>(initialMemberships ?? []);
  const [newOrders, setNewOrders] = useState(0);
  const [email, setEmail] = useState(initialEmail ?? '');
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const token = () => localStorage.getItem('accessToken')!;

  useEffect(() => { setEmail(localStorage.getItem('userEmail') ?? ''); }, []);

  useEffect(() => {
    apiFetch<Membership[]>('/restaurants', { token: token() })
      .then(setMemberships).catch(() => {});
  }, []);

  // Roles that can read the NEW-orders list (the kitchen cannot).
  const canSeeNew = role === 'OWNER' || role === 'MANAGER' || role === 'CASHIER';
  const pollNew = useCallback(async () => {
    if (!canSeeNew) return;
    try {
      const list = await apiFetch<unknown[]>(`/restaurants/${restaurantId}/orders?status=NEW&limit=50`, { token: token() });
      setNewOrders(list.length);
    } catch { /* keep last count */ }
  }, [restaurantId, canSeeNew]);
  useEffect(() => {
    void pollNew();
    const id = setInterval(() => { if (!document.hidden) void pollNew(); }, 30000);
    return () => clearInterval(id);
  }, [pollNew]);

  const toggleMenu = (m: 'restaurants' | 'profile') => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setMenuOpen((cur) => (cur === m ? 'none' : m));
  };
  const closeSoon = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setMenuOpen('none'), 150);
  };

  function logout() {
    localStorage.removeItem('accessToken');
    clearTokenCookie();
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('userEmail');
    router.push('/login');
  }

  const base = `/dashboard/restaurants/${restaurantId}`;
  const allLinks: { key: Section; label: string; icon: keyof typeof ICONS }[] = [
    { key: 'overview', label: t('owner.navOverview'), icon: 'overview' },
    { key: 'orders', label: t('owner.navOrders'), icon: 'orders' },
    { key: 'pos', label: t('owner.navPos'), icon: 'orders' },
    { key: 'shift', label: t('shift.nav'), icon: 'kitchen' },
    { key: 'history', label: t('owner.navHistory'), icon: 'orders' },
    { key: 'stats', label: t('owner.navStats'), icon: 'analytics' },
    { key: 'items', label: t('owner.navItems'), icon: 'analytics' },
    { key: 'shifts', label: t('shift.navLog'), icon: 'team' },
    { key: 'kitchen', label: t('staff.navKitchen'), icon: 'kitchen' },
    { key: 'courier', label: t('courier.nav'), icon: 'orders' },
    { key: 'couriers', label: t('couriers.title'), icon: 'orders' },
    { key: 'menu', label: t('owner.navMenu'), icon: 'menu' },
    { key: 'analytics', label: t('owner.navAnalytics'), icon: 'analytics' },
    { key: 'currencies', label: t('currency.nav'), icon: 'analytics' },
    { key: 'discounts', label: t('discounts.nav'), icon: 'billing' },
    { key: 'team', label: t('staff.navTeam'), icon: 'team' },
    { key: 'tables', label: t('tables.nav'), icon: 'menu' },
    { key: 'printers', label: t('printers.nav'), icon: 'kitchen' },
    { key: 'billing', label: t('billing.nav'), icon: 'billing' },
  ];
  // Navigation only shows what the role may open (the API enforces it as well).
  const menuLinks = allLinks
    .filter((l) => (role ? SECTIONS[role].includes(l.key) : false))
    .map((l) => ({ ...l, href: sectionHref(restaurantId, l.key) }));
  const staffOnly = role === 'CASHIER' || role === 'KITCHEN' || role === 'COURIER';
  const accountLinks = [
    ...(staffOnly ? [] : [{ href: '/dashboard', label: t('owner.navRestaurants'), icon: 'restaurants' as const }]),
    ...(role === 'OWNER' || role === 'MANAGER' ? [{ href: slug ? `/m/${slug}` : '/dashboard', label: t('owner.navPreview'), icon: 'preview' as const }] : []),
  ];
  const sqn = sq.trim().toLowerCase();
  const hit = (label: string) => !sqn || label.toLowerCase().includes(sqn);
  const shownMenu = menuLinks.filter((l) => hit(l.label));
  const shownAccount = accountLinks.filter((l) => hit(l.label));
  const firstHit = shownMenu[0]?.href ?? shownAccount[0]?.href;
  const focusSearch = () => {
    if (collapsed) toggleCollapsed();
    setTimeout(() => sideInput.current?.focus(), 60);
  };
  const title = menuLinks.find((l) => l.key === section)?.label ?? '';

  return (
    <div className="oshell" data-splash={opening ? '1' : undefined} data-collapsed={collapsed ? '1' : '0'}>
      {splash && <DashSplash brand={t('nav.brand')} icon={<BrandMark size={58} />} />}
      <button type="button" className="oside-toggle" onClick={toggleCollapsed} aria-expanded={!collapsed}
        aria-controls="owner-sidebar" aria-label={collapsed ? t('owner.expand') : t('owner.collapse')}>
        <Icon d={ICONS.collapse} />
      </button>
      <aside id="owner-sidebar" className={'oside' + (open ? ' open' : '')}>
        <Link href="/dashboard" className="oside-brand" onClick={() => setOpen(false)}>
          <BrandMark size={34} className="brand-logo" />
          <span className="oside-lbl">{t('nav.brand')}</span>
        </Link>
        <div className="oside-search" role="search" data-tip={t('owner.sideSearch')}>
          <button type="button" className="oside-search-btn" aria-label={t('owner.sideSearchLabel')} onClick={focusSearch} tabIndex={collapsed ? 0 : -1}>
            <Icon d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" />
          </button>
          <input ref={sideInput} className="oside-search-input" value={sq} placeholder={t('owner.sideSearch')}
            aria-label={t('owner.sideSearchLabel')} tabIndex={collapsed ? -1 : 0}
            onChange={(e) => setSq(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSq('');
              if (e.key === 'Enter' && firstHit) { setSq(''); setOpen(false); router.push(firstHit); }
            }} />
        </div>
        <nav className="oside-nav" aria-label={t('owner.dash')}>
          {shownMenu.length > 0 && <p className="oside-section"><span className="oside-lbl">{t('owner.sectionMenu')}</span></p>}
          {shownMenu.map((l, i) => (
            <Link key={l.key} style={{ '--i': i } as React.CSSProperties} href={l.href} onClick={() => setOpen(false)}
              data-tip={l.label}
              className={'oside-link' + (section === l.key ? ' active' : '')} aria-current={section === l.key ? 'page' : undefined}>
              <Icon d={ICONS[l.icon]} /><span className="oside-lbl">{l.label}</span>
              {l.key === 'orders' && newOrders > 0 && <span className="oside-badge" aria-label={`${newOrders} ${t('owner.newOrders')}`}>{newOrders}</span>}
            </Link>
          ))}
          {shownAccount.length > 0 && <p className="oside-section"><span className="oside-lbl">{t('owner.sectionAccount')}</span></p>}
          {shownMenu.length + shownAccount.length === 0 && <p className="oside-nomatch" role="status">{t('owner.sideNoMatch')}</p>}
          {shownAccount.map((l) => (
            <Link key={l.href + l.label} href={l.href} onClick={() => setOpen(false)} className="oside-link" data-tip={l.label}>
              <Icon d={ICONS[l.icon]} /><span className="oside-lbl">{l.label}</span>
            </Link>
          ))}
        </nav>
        {role === 'OWNER' && (
          <Link href={`${base}/billing`} className="oside-upgrade" data-tip={t('owner.upgrade')} onClick={() => setOpen(false)}>
            <Icon d={ICONS.sparkle} /><span className="oside-lbl">{t('owner.upgrade')}</span>
          </Link>
        )}
      </aside>
      {open && <button type="button" className="oside-backdrop" aria-label="close" onClick={() => setOpen(false)} />}

      <div className="omain">
        <header className="oheader" style={{
            background: 'color-mix(in srgb, var(--bg) 82%, transparent)',
            backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          }}>
          <button type="button" className="oburger" aria-label="menu" onClick={() => setOpen((v) => !v)}>
            <Icon d={ICONS.menu} />
          </button>
          {title && <span className="opagetitle">{title}</span>}
          {searchOn ? (
            <label className="osearch">
              <Icon d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" />
              <input value={search} onChange={(e) => setSearchStable(e.target.value)}
                placeholder={t('owner.search')} aria-label={t('owner.search')} />
            </label>
          ) : null}
          <span className="oheader-end">
            <LanguageSwitcher compact />

            {canSeeNew && <Link href={`${base}/orders`} className="oicon-btn" aria-label={newOrders > 0 ? `${t('owner.notifications')} ${newOrders}` : t('owner.notifications')}>
              <Icon d={ICONS.bell} />
              {newOrders > 0 && <span className="obadge" aria-label={`${newOrders} ${t('owner.newOrders')}`}>{newOrders}</span>}
            </Link>}

            <span className="omenu-wrap">
              <button type="button" className="orest-chip" onClick={() => toggleMenu('restaurants')} onBlur={closeSoon}
                aria-haspopup="true" aria-expanded={menuOpen === 'restaurants'} aria-label={`${restaurantName} ${t('owner.switchRestaurant')}`.trim()}>
                <span className="orest-dot" aria-hidden="true" />
                <span className="orest-name">{restaurantName}</span>
                <Icon d={ICONS.chevron} />
              </button>
              {menuOpen === 'restaurants' && (
                <div className="omenu" role="menu" onMouseDown={(e) => e.preventDefault()}>
                  {memberships.map((m) => (
                    <Link key={m.restaurant.id} role="menuitem" className="omenu-item"
                      href={`/dashboard/restaurants/${m.restaurant.id}${m.role === 'CASHIER' ? '/orders' : m.role === 'KITCHEN' ? '/kitchen' : m.role === 'COURIER' ? '/courier' : '/overview'}`}
                      onClick={() => setMenuOpen('none')}>
                      {m.restaurant.name}
                    </Link>
                  ))}
                  {memberships.length === 0 && <span className="omenu-item muted">{restaurantName}</span>}
                </div>
              )}
            </span>

            <span className="omenu-wrap">
              <button type="button" className="oicon-btn" onClick={() => toggleMenu('profile')} onBlur={closeSoon}
                aria-haspopup="true" aria-expanded={menuOpen === 'profile'} aria-label={t('owner.profile')}>
                <Icon d={ICONS.user} />
              </button>
              {menuOpen === 'profile' && (
                <div className="omenu" role="menu" onMouseDown={(e) => e.preventDefault()}>
                  {email && <span className="omenu-item muted" style={{ cursor: 'default' }} dir="ltr">{email}</span>}
                  <button type="button" role="menuitem" className="omenu-item" onClick={logout}>
                    <Icon d={ICONS.logout} /> {t('owner.logout')}
                  </button>
                </div>
              )}
            </span>
          </span>
        </header>
        {/* The page below the shell reads the header search through this context. */}
        <OwnerShellCtx.Provider value={ctx}>
          <div className="ocontent" key={pathname}>
            {/* The server gates the first request; this gates every client-side
                navigation, which the server layout never sees. */}
            {allowedNow ? children : role ? <NotAllowed role={role} restaurantId={restaurantId} /> : null}
          </div>
        </OwnerShellCtx.Provider>
        {/* Any open dashboard page is the till's printer: it leases and prints due checks. */}
        {restaurantId && <PrintRunner />}
        <Copyright className="ofoot" />
      </div>
    </div>
  );
}
