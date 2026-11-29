'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../I18n';

/**
 * Dribbble-style owner shell: inline-start sidebar navigation + top header
 * with search and the restaurant chip. RTL-aware: the sidebar sits on the
 * inline-start side, so it flips to the right in Arabic automatically.
 */

type NavKey = 'overview' | 'orders' | 'menu' | 'analytics' | 'none';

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
  restaurants: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
  preview: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zm11 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};

export default function OwnerShell({
  restaurantId, restaurantName, slug, active, children,
  searchValue, onSearch,
}: {
  restaurantId: string;
  restaurantName: string;
  slug: string;
  active: NavKey;
  children: React.ReactNode;
  searchValue?: string;
  onSearch?: (q: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  const base = `/dashboard/restaurants/${restaurantId}`;
  const menuLinks: { key: NavKey; href: string; label: string; icon: keyof typeof ICONS }[] = [
    { key: 'overview', href: `${base}/overview`, label: t('owner.navOverview'), icon: 'overview' },
    { key: 'orders', href: `${base}/orders`, label: t('owner.navOrders'), icon: 'orders' },
    { key: 'menu', href: base, label: t('owner.navMenu'), icon: 'menu' },
    { key: 'analytics', href: `${base}/analytics`, label: t('owner.navAnalytics'), icon: 'analytics' },
  ];
  const accountLinks = [
    { href: '/dashboard', label: t('owner.navRestaurants'), icon: 'restaurants' as const },
    { href: `/m/${slug}`, label: t('owner.navPreview'), icon: 'preview' as const },
  ];

  const nav = (
    <nav className="oside-nav" aria-label={t('owner.dash')}>
      <p className="oside-section">{t('owner.sectionMenu')}</p>
      {menuLinks.map((l) => (
        <Link key={l.key} href={l.href} onClick={() => setOpen(false)}
          className={'oside-link' + (active === l.key ? ' active' : '')} aria-current={active === l.key ? 'page' : undefined}>
          <Icon d={ICONS[l.icon]} /><span>{l.label}</span>
        </Link>
      ))}
      <p className="oside-section">{t('owner.sectionAccount')}</p>
      {accountLinks.map((l) => (
        <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="oside-link">
          <Icon d={ICONS[l.icon]} /><span>{l.label}</span>
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="oshell">
      <aside className={'oside' + (open ? ' open' : '')}>
        <Link href="/dashboard" className="oside-brand" onClick={() => setOpen(false)}>
          <span className="oside-logo" aria-hidden="true"><Icon d={ICONS.restaurants} /></span>
          <span>{t('nav.brand')}</span>
        </Link>
        {nav}
      </aside>
      {open && <button type="button" className="oside-backdrop" aria-label="close" onClick={() => setOpen(false)} />}

      <div className="omain">
        <header className="oheader">
          <button type="button" className="oburger" aria-label="menu" onClick={() => setOpen((v) => !v)}>
            <Icon d={ICONS.menu} />
          </button>
          {onSearch ? (
            <label className="osearch">
              <Icon d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" />
              <input value={searchValue ?? ''} onChange={(e) => onSearch(e.target.value)}
                placeholder={t('owner.search')} aria-label={t('owner.search')} />
            </label>
          ) : <span />}
          <Link href={`/m/${slug}`} className="orest-chip" title={slug}>
            <span className="orest-dot" aria-hidden="true" />
            <span className="orest-name">{restaurantName}</span>
          </Link>
        </header>
        <div className="ocontent">{children}</div>
      </div>
    </div>
  );
}
