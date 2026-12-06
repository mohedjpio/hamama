'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import { useShellSearch } from '../../../../../components/owner/ShellContext';
import CountTo from '../../../../../components/owner/CountTo';
import { shouldSplash } from '../../../../../components/owner/DashSplash';

export interface Restaurant { id: string; name: string; slug: string; currency?: string }
export interface OrderStats {
  days: number; currency: string;
  totals: { orders: number; cancelled: number; revenue: number; avgOrderValue: number };
  statusBreakdown: Record<string, number>;
  series: { date: string; orders: number; revenue: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
  customers: { unique: number; returning: number };
}
export interface Overview { totals: { menuViews: number; qrScans: number; uniqueVisitors: number }; series: { date: string; menuViews: number }[] }
export interface Order {
  id: string; orderNumber: number; customerName: string; customerPhone: string;
  total: string; status: string; type: string; createdAt: string;
}

// Literal on purpose: these strings are appended with an alpha suffix
// ("#2563eb" + "1f") and handed to SVG stroke attributes, neither of which can
// take a var(). Same values as the tokens they mirror - if a token's value
// changes, change it here too.
const STATUS_COLORS: Record<string, string> = {
  NEW: '#c14e1d', CONFIRMED: '#2563eb', PREPARING: '#b45309', READY: '#15803d',
  OUT_FOR_DELIVERY: '#7c3aed', COMPLETED: '#4b5563', CANCELLED: '#9ca3af',
};
const STATUS_KEYS = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];
const KPI_ICONS = {
  orders: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-3 8 2 2 4-4',
  money: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  avg: 'M3 3v18h18M7 14l4-4 4 3 5-6',
  views: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zm11 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};

function num(n: number, locale: string) {
  return n.toLocaleString(locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US');
}

/** Percent change between the first and second half of a series; null when no baseline. */
function delta(series: number[]): number | null {
  const mid = Math.floor(series.length / 2);
  const prev = series.slice(0, mid).reduce((a, b) => a + b, 0);
  const cur = series.slice(mid).reduce((a, b) => a + b, 0);
  if (prev === 0) return null; // no honest baseline when the previous period was empty
  return Math.round(((cur - prev) / prev) * 100);
}

function DeltaBadge({ value, locale, title }: { value: number | null; locale: string; title: string }) {
  if (value === null) return <span className="kpi-delta flat" title={title}>—</span>;
  const cls = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
  return <span className={`kpi-delta ${cls}`} title={title}>{value > 0 ? '↑' : value < 0 ? '↓' : ''} {num(Math.abs(value), locale)}%</span>;
}

/** The first paint the server renders; the client takes over from it. */
export interface InitialOverview {
  restaurant: Restaurant;
  stats: OrderStats;
  views: Overview;
  orders: Order[];
}

export default function OwnerOverviewClient({ initial }: { initial: InitialOverview | null }) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;

  // Server-rendered first paint; the effect below refetches on mount either way,
  // so live updates and the 7/30 switch behave exactly as before.
  const [restaurant, setRestaurant] = useState<Restaurant | null>(initial?.restaurant ?? null);
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<OrderStats | null>(initial?.stats ?? null);
  const [views, setViews] = useState<Overview | null>(initial?.views ?? null);
  const [orders, setOrders] = useState<Order[]>(initial?.orders ?? []);
  const [search] = useShellSearch();
  // wait for the opening splash on the first dashboard view of a session
  const [enterMs] = useState(() => (shouldSplash() ? 900 : 150));
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [r, os, ov, list] = await Promise.all([
        apiFetch<Restaurant>(`/restaurants/${restaurantId}`, { token: token() }),
        apiFetch<OrderStats>(`/restaurants/${restaurantId}/analytics/orders?days=${days}`, { token: token() }),
        apiFetch<Overview>(`/restaurants/${restaurantId}/analytics/overview?days=${days}`, { token: token() }),
        apiFetch<Order[]>(`/restaurants/${restaurantId}/orders?limit=50`, { token: token() }),
      ]);
      setRestaurant(r); setStats(os); setViews(ov);
      setOrders([...list].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)));
      setError('');
    } catch (e) {
      if ((e as { status?: number }).status === 401) { router.push('/login'); return; }
      setError(t('errors.GENERIC'));
    }
  }, [restaurantId, days]);
  useEffect(() => { void load(); }, [load]);

  const currency = stats?.currency ?? restaurant?.currency ?? 'EGP';
  const fmtMoney = (n: number) => formatPrice(n, currency, locale);

  const recent = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const list = q
      ? orders.filter((o) => String(o.orderNumber).includes(q)
        || o.customerName.toLowerCase().includes(q)
        || (digits.length > 0 && o.customerPhone.includes(digits)))
      : orders;
    return list.slice(0, 8);
  }, [orders, search]);

  const todayKey = new Date().toISOString().slice(0, 10);
  const todaySeries = stats?.series.find((s) => s.date === todayKey);
  const todayOrders = todaySeries?.orders ?? 0;
  const todayCompleted = orders.filter((o) => o.createdAt.slice(0, 10) === todayKey && o.status === 'COMPLETED').length;
  const todayPending = orders.filter((o) => o.createdAt.slice(0, 10) === todayKey && !['COMPLETED', 'CANCELLED'].includes(o.status)).length;

  const empty = stats !== null && views !== null
    && stats.totals.orders === 0 && stats.totals.cancelled === 0 && views.totals.menuViews === 0;

  // donut geometry
  const donutTotal = STATUS_KEYS.reduce((a, k) => a + (stats?.statusBreakdown[k] ?? 0), 0);
  const R = 15.9155; // circumference = 100
  let offset = 25; // start at top
  const segments = STATUS_KEYS.filter((k) => stats?.statusBreakdown[k]).map((k) => {
    const pct = donutTotal ? (stats!.statusBreakdown[k] / donutTotal) * 100 : 0;
    const seg = { key: k, pct, off: offset, count: stats!.statusBreakdown[k] };
    offset -= pct;
    return seg;
  });

  const maxRevenue = Math.max(1, ...(stats?.series.map((r) => r.revenue) ?? [1]));
  const week = stats ? stats.series.slice(-7) : [];
  const weekOrders = week.reduce((a, r) => a + r.orders, 0);
  const weekRevenue = week.reduce((a, r) => a + r.revenue, 0);

  const kpis = stats && views ? ([
    { icon: KPI_ICONS.orders, color: 'var(--accent)', n: stats.totals.orders, fmt: (n: number) => num(Math.round(n), locale), label: t('owner.kpiOrders'), d: delta(stats.series.map((s) => s.orders)) },
    { icon: KPI_ICONS.money, color: 'var(--green-600)', n: stats.totals.revenue, fmt: fmtMoney, label: t('owner.kpiRevenue'), d: delta(stats.series.map((s) => s.revenue)) },
    { icon: KPI_ICONS.avg, color: 'var(--blue-600)', n: stats.totals.avgOrderValue, fmt: fmtMoney, label: t('owner.kpiAvg'), d: null },
    { icon: KPI_ICONS.views, color: 'var(--amber-700)', n: views.totals.menuViews, fmt: (n: number) => num(Math.round(n), locale), label: t('owner.kpiViews'), d: delta(views.series.map((s) => s.menuViews)) },
  ] as const) : [];
  const cnt = (n: number) => <CountTo value={n} format={(x) => num(Math.round(x), locale)} delayMs={enterMs} />;

  if (!restaurant) {
    return <main className="container" style={{ paddingTop: '2rem' }}>{error || t('common.loading')}</main>;
  }

  return (
    <main style={{ display: 'contents' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.8rem', flexWrap: 'wrap', margin: '0.6rem 0 1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.45rem', margin: 0 }}>{t('owner.dash')}</h1>
          <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('owner.dashLead')}</p>
        </div>
        <span className="leader" aria-hidden="true" />
        <span style={{ display: 'inline-flex', gap: 4 }}>
          {([7, 30] as const).map((d) => (
            <button key={d} onClick={() => setDays(d)} className={'pill' + (days === d ? ' active' : '')}>
              {d === 7 ? t('owner.last7') : t('owner.last30')}
            </button>
          ))}
        </span>
        <Link href={`/dashboard/restaurants/${restaurantId}/analytics`} className="btn btn-ghost" style={{ padding: '0.35rem 0.85rem' }}>
          {t('owner.fullReport')}
        </Link>
      </div>
      {error && <p role="alert" className="small" style={{ color: '#b3261e' }}>{error}</p>}

      {empty && (
        <div className="dash-card" style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
          <h2 style={{ justifyContent: 'center' }}>{t('owner.emptyTitle')}</h2>
          <p className="muted" style={{ margin: 0 }}>{t('owner.emptyLead')}</p>
        </div>
      )}

      {stats && views && !empty && (
        <>
          <div className="kpi-grid">
            {kpis.map((k) => (
              <div className="kpi" key={k.label}>
                <div className="kpi-top">
                  <span className="kpi-icon" style={{ background: k.color }} aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={k.icon} /></svg>
                  </span>
                  <DeltaBadge value={k.d} locale={locale} title={t('owner.vsPrev')} />
                </div>
                <div className="kpi-value"><CountTo value={k.n} format={k.fmt} delayMs={enterMs} /></div>
                <div className="kpi-label">{k.label}</div>
              </div>
            ))}
          </div>

          <div className="dash-grid">
            <section className="dash-card">
              <h2>{t('owner.revenueTitle')}</h2>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120, direction: 'ltr' }}>
                {stats.series.map((r, bi) => (
                  <div key={r.date} title={`${r.date}: ${fmtMoney(r.revenue)} · ${r.orders}`}
                    style={{ flex: 1, minWidth: 3, height: '100%', display: 'flex', alignItems: 'flex-end' }}>
                    <div className="o-bar" style={{ '--bi': bi, flex: 1, borderRadius: 4, background: 'var(--accent, var(--accent))', opacity: 0.88,
                      height: `${Math.max(r.revenue ? 5 : 1.5, (r.revenue / maxRevenue) * 100)}%` } as React.CSSProperties} />
                  </div>
                ))}
              </div>
              <div className="muted small" style={{ display: 'flex', justifyContent: 'space-between', direction: 'ltr', marginTop: 4 }}>
                <span>{stats.series[0]?.date.slice(5)}</span><span>{stats.series[stats.series.length - 1]?.date.slice(5)}</span>
              </div>
            </section>

            <section className="dash-card">
              <h2>{t('owner.performance')}</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
                <svg width="104" height="104" viewBox="0 0 42 42" role="img" aria-label={t('owner.performance')} style={{ flexShrink: 0 }}>
                  <circle cx="21" cy="21" r={R} fill="none" stroke="var(--accent-soft, var(--accent-soft))" strokeWidth="6" />
                  {segments.map((s) => (
                    <circle className="o-seg" key={s.key} cx="21" cy="21" r={R} fill="none"
                      stroke={STATUS_COLORS[s.key]} strokeWidth="6"
                      strokeDasharray={`${s.pct} ${100 - s.pct}`} strokeDashoffset={s.off} />
                  ))}
                  <text x="21" y="20" textAnchor="middle" style={{ fontSize: '8px', fontWeight: 800, fill: 'var(--ink)' }}>{num(donutTotal, locale)}</text>
                  <text x="21" y="27" textAnchor="middle" style={{ fontSize: '3.4px', fill: 'var(--muted)' }}>{t('owner.totalCount')}</text>
                </svg>
                <div className="donut-legend">
                  {segments.map((s) => (
                    <span key={s.key}>
                      <i style={{ width: 9, height: 9, borderRadius: 3, background: STATUS_COLORS[s.key], display: 'inline-block' }} />
                      {t(`orders.status.${s.key}`)} · {num(s.count, locale)}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <section className="dash-card more-card">
              <h2>{t('owner.moreTitle')}</h2>
              <div className="more-stats">
                <div className="more-stat"><b>{cnt(todayOrders)}</b><span>{t('owner.todayOrders')}</span></div>
                <div className="more-stat"><b>{cnt(todayCompleted)}</b><span>{t('owner.todayCompleted')}</span></div>
                <div className="more-stat"><b>{cnt(todayPending)}</b><span>{t('owner.todayPending')}</span></div>
              </div>
            </section>
          </div>

          <div className="dash-grid-2">
            <section className="dash-card">
              <h2>{t('owner.reports')}</h2>
              <p className="small" style={{ margin: '0.2rem 0', fontWeight: 700 }}>{t('owner.weekReport')}</p>
              <p className="muted small" style={{ margin: '0.2rem 0 0.8rem' }}>
                {num(weekOrders, locale)} {t('owner.ordersWord')} · {fmtMoney(weekRevenue)}
              </p>
              <p className="muted small" style={{ margin: '0 0 0.8rem' }}>{t('owner.downloadHint')}</p>
              <Link href={`/dashboard/restaurants/${restaurantId}/analytics`} className="btn btn-primary" style={{ padding: '0.45rem 1rem', fontSize: '0.85rem' }}>
                {t('owner.openAnalytics')}
              </Link>
            </section>

            <section className="dash-card">
              <h2>{t('owner.customers')}</h2>
              <div style={{ display: 'flex', gap: '1.2rem', alignItems: 'baseline' }}>
                <b style={{ fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>{cnt(stats.customers.unique)}</b>
                <span className="muted small">{t('owner.uniqueCustomers')}</span>
              </div>
              <div className="cust-bar" role="img" aria-label={`${stats.customers.returning}/${stats.customers.unique}`}>
                <div style={{ width: `${stats.customers.unique ? (stats.customers.returning / stats.customers.unique) * 100 : 0}%`, background: 'var(--accent, var(--accent))' }} />
              </div>
              <div className="muted small" style={{ display: 'flex', gap: '1rem' }}>
                <span>{t('owner.returning')}: {num(stats.customers.returning, locale)}</span>
                <span>{t('owner.newOnes')}: {num(stats.customers.unique - stats.customers.returning, locale)}</span>
              </div>
            </section>

            <section className="dash-card">
              <h2>{t('owner.recentOrders')}</h2>
              {recent.length === 0 && <p className="muted small" style={{ margin: 0 }}>{orders.length === 0 ? t('owner.noOrders') : t('owner.noMatch')}</p>}
              {recent.map((o) => (
                <div className="order-row" key={o.id}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      #{num(o.orderNumber, locale)} · {o.customerName}
                    </div>
                    <div className="muted small" dir="auto">{o.customerPhone}</div>
                  </div>
                  <span className="leader" aria-hidden="true" />
                  <span className="small" style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{fmtMoney(Number(o.total))}</span>
                  <span className="status-chip" style={{ background: `${STATUS_COLORS[o.status] ?? 'var(--gray-400)'}1f`, color: `color-mix(in srgb, ${STATUS_COLORS[o.status] ?? '#6b7280'} 72%, var(--black))` }}>
                    {t(`orders.status.${o.status}`)}
                  </span>
                </div>
              ))}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
