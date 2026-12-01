'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import CountTo from '../../../../../components/owner/CountTo';
import { useI18n } from '../../../../../components/I18n';

interface Overview {
  days: number;
  totals: { menuViews: number; qrScans: number; uniqueVisitors: number };
  series: { date: string; menuViews: number; qrScans: number; uniqueVisitors: number }[];
}
interface PopularEntry { id: string; name: string; views: number }
interface OrderStats {
  days: number;
  currency: string;
  totals: { orders: number; cancelled: number; revenue: number; avgOrderValue: number };
  statusBreakdown: Record<string, number>;
  typeBreakdown: Record<string, number>;
  peakHoursUtc: { hour: number; count: number }[];
  series: { date: string; orders: number; revenue: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
}
const STATUS_COLORS: Record<string, string> = {
  NEW: '#c14e1d', CONFIRMED: '#2563eb', PREPARING: '#b45309',
  READY: '#15803d', OUT_FOR_DELIVERY: '#7c3aed', COMPLETED: '#4b5563', CANCELLED: '#9ca3af',
};
const STATUS_KEYS = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

export default function AnalyticsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;

  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [products, setProducts] = useState<PopularEntry[]>([]);
  const [categories, setCategories] = useState<PopularEntry[]>([]);
  const [orderStats, setOrderStats] = useState<OrderStats | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [o, p, c, os] = await Promise.all([
        apiFetch<Overview>(`/restaurants/${restaurantId}/analytics/overview?days=${days}`, { token: token() }),
        apiFetch<PopularEntry[]>(`/restaurants/${restaurantId}/analytics/popular-products?days=${days}`, { token: token() }),
        apiFetch<PopularEntry[]>(`/restaurants/${restaurantId}/analytics/popular-categories?days=${days}`, { token: token() }),
        apiFetch<OrderStats>(`/restaurants/${restaurantId}/analytics/orders?days=${days}`, { token: token() }),
      ]);
      setOverview(o); setProducts(p); setCategories(c); setOrderStats(os); setError('');
    } catch (e) {
      if ((e as { status?: number }).status === 401) { router.push('/login'); return; }
      setError(t('errors.GENERIC'));
    }
  }, [restaurantId, days]);
  useEffect(() => { void load(); }, [load]);

  const maxViews = Math.max(1, ...(overview?.series.map((r) => r.menuViews) ?? [1]));
  const empty = overview !== null && overview.totals.menuViews === 0 && overview.totals.qrScans === 0
    && (orderStats === null || (orderStats.totals.orders === 0 && orderStats.totals.cancelled === 0));
  const maxOrders = Math.max(1, ...(orderStats?.series.map((r) => r.orders) ?? [1]));
  const maxRevenue = Math.max(1, ...(orderStats?.series.map((r) => r.revenue) ?? [1]));
  const maxPeak = Math.max(1, ...(orderStats?.peakHoursUtc.map((h) => h.count) ?? [1]));
  const nf = locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
  const cnt = (n: number) => <CountTo value={n} format={(x) => Math.round(x).toLocaleString(nf)} delayMs={150} />;
  const money = (n: number) => <CountTo value={n} format={(x) => fmtMoney(x)} delayMs={150} />;
  const fmtMoney = (n: number) => formatPrice(n, orderStats?.currency ?? 'EGP', locale);

  return (
    <>
      <main className="container" style={{ paddingTop: '1.5rem', paddingBottom: '3rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <h1 style={{ fontSize: '1.4rem', margin: 0 }}>{t('analytics.title')}</h1>
          <span style={{ display: 'inline-flex', gap: 4 }}>
            {[7, 30].map((d) => (
              <button key={d} onClick={() => setDays(d)} className={'pill' + (days === d ? ' active' : '')}>
                {d === 7 ? t('analytics.last7') : t('analytics.last30')}
              </button>
            ))}
          </span>
          <span className="leader" aria-hidden="true" />
          <Link href={`/dashboard/restaurants/${restaurantId}`} className="btn btn-ghost" style={{ padding: '0.4rem 0.9rem' }}>{t('analytics.backToBuilder')}</Link>
          <Link href={`/dashboard/restaurants/${restaurantId}/orders`} className="btn btn-ghost" style={{ padding: '0.4rem 0.9rem' }}>{t('analytics.ordersLink')}</Link>
        </div>
        {error && <p role="alert" className="small" style={{ color: '#b3261e' }}>{error}</p>}
        {empty && <div className="card"><p className="muted" style={{ margin: 0 }}>{t('analytics.noData')}</p></div>}
        {overview && !empty && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
              {([
                [t('analytics.menuViews'), overview.totals.menuViews],
                [t('analytics.qrScans'), overview.totals.qrScans],
                [t('analytics.visitors'), overview.totals.uniqueVisitors],
              ] as const).map(([label, n], i) => (
                <div key={label} className="card a-card" style={{ textAlign: 'center', '--i': i } as React.CSSProperties}>
                  <div style={{ fontSize: '1.7rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{cnt(n)}</div>
                  <div className="muted small">{label}</div>
                </div>
              ))}
            </div>

            <section className="card a-card" style={{ marginTop: '0.8rem', '--i': 5 } as React.CSSProperties}>
              <h2 style={{ fontSize: '1rem', marginBottom: '0.6rem' }}>{t('analytics.perDay')}</h2>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90, direction: 'ltr' }}>
                {overview.series.map((r, bi) => (
                  <div key={r.date} title={`${r.date}: ${r.menuViews}`} className="o-bar"
                    style={{ '--bi': bi, flex: 1, minWidth: 3, borderRadius: 3, background: 'var(--accent, #c14e1d)',
                      height: `${Math.max(4, (r.menuViews / maxViews) * 100)}%`, opacity: 0.85 } as React.CSSProperties} />
                ))}
              </div>
            </section>

            {orderStats && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem', marginTop: '0.8rem' }}>
                  {([
                    [t('analytics.orders'), cnt(orderStats.totals.orders)],
                    [t('analytics.revenue'), money(orderStats.totals.revenue)],
                    [t('analytics.avgOrder'), money(orderStats.totals.avgOrderValue)],
                    [t('analytics.cancelled'), cnt(orderStats.totals.cancelled)],
                  ] as const).map(([label, v], i) => (
                    <div key={label} className="card a-card" style={{ textAlign: 'center', '--i': i + 3 } as React.CSSProperties}>
                      <div style={{ fontSize: '1.5rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
                      <div className="muted small">{label}</div>
                    </div>
                  ))}
                </div>

                <section className="card a-card" style={{ marginTop: '0.8rem', '--i': 5 } as React.CSSProperties}>
                  <h2 style={{ fontSize: '1rem', marginBottom: '0.6rem' }}>{t('analytics.ordersPerDay')}</h2>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90, direction: 'ltr' }}>
                    {orderStats.series.map((r, bi) => (
                      <div key={r.date} title={`${r.date}: ${r.orders} / ${fmtMoney(r.revenue)}`}
                        style={{ flex: 1, minWidth: 3, height: '100%', display: 'flex', alignItems: 'flex-end', gap: 1, '--bi': bi } as React.CSSProperties}>
                        <div className="o-bar" style={{ flex: 1, borderRadius: 3, background: 'var(--accent, #c14e1d)', height: `${Math.max(r.orders ? 6 : 2, (r.orders / maxOrders) * 100)}%`, opacity: 0.9 }} />
                        <div className="o-bar" style={{ flex: 1, borderRadius: 3, background: '#15803d', height: `${Math.max(r.revenue ? 6 : 2, (r.revenue / maxRevenue) * 100)}%`, opacity: 0.75 }} />
                      </div>
                    ))}
                  </div>
                  <div className="muted small" style={{ display: 'flex', gap: '1rem', marginTop: '0.4rem' }}>
                    <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: 'var(--accent, #c14e1d)', marginInlineEnd: 4 }} />{t('analytics.orders')}</span>
                    <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: '#15803d', marginInlineEnd: 4 }} />{t('analytics.revenue')}</span>
                  </div>
                </section>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem', marginTop: '0.8rem' }}>
                  <section className="card a-card" style={{ '--i': 7 } as React.CSSProperties}>
                    <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>{t('analytics.statusBreakdown')}</h2>
                    {Object.keys(orderStats.statusBreakdown).length > 0 && (
                      <div className="a-stack" aria-hidden="true">
                        {STATUS_KEYS.filter((k) => orderStats.statusBreakdown[k]).map((k, i) => (
                          <i key={k} style={{ flexGrow: orderStats.statusBreakdown[k], background: STATUS_COLORS[k], '--si': i } as React.CSSProperties} />
                        ))}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                      {STATUS_KEYS.filter((k) => orderStats.statusBreakdown[k]).map((k) => (
                        <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--border)', borderRadius: 999, padding: '0.25rem 0.7rem', fontSize: '0.82rem' }}>
                          <span style={{ width: 8, height: 8, borderRadius: 999, background: STATUS_COLORS[k] }} />
                          {t(`orders.status.${k}`)} · {orderStats.statusBreakdown[k].toLocaleString(locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US')}
                        </span>
                      ))}
                      {Object.keys(orderStats.statusBreakdown).length === 0 && <span className="muted small">{t('analytics.noData')}</span>}
                    </div>
                  </section>
                  <section className="card a-card" style={{ '--i': 7 } as React.CSSProperties}>
                    <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>{t('analytics.peakHours')}</h2>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 56, direction: 'ltr' }}>
                      {orderStats.peakHoursUtc.map((h) => (
                        <div key={h.hour} title={`${h.hour}:00 UTC · ${h.count}`} className="o-bar"
                          style={{ '--bi': h.hour, flex: 1, minWidth: 2, borderRadius: 2, background: 'var(--accent, #c14e1d)', height: `${Math.max(h.count ? 8 : 2, (h.count / maxPeak) * 100)}%`, opacity: 0.8 } as React.CSSProperties} />
                      ))}
                    </div>
                    <div className="muted small" style={{ display: 'flex', justifyContent: 'space-between', direction: 'ltr' }}><span>0</span><span>12</span><span>23</span></div>
                  </section>
                </div>

                <section className="card a-card" style={{ marginTop: '0.8rem', '--i': 5 } as React.CSSProperties}>
                  <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>{t('analytics.topByOrders')}</h2>
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {orderStats.topProducts.map((pr) => (
                      <li key={pr.name} style={{ display: 'flex', gap: '0.5rem', padding: '0.3rem 0', borderBottom: '1px solid var(--border)' }}>
                        <span>{pr.name}</span>
                        <span className="leader" aria-hidden="true" />
                        <span className="muted small" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {pr.quantity.toLocaleString(locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US')} {t('analytics.ordersCount')} · {fmtMoney(pr.revenue)}
                        </span>
                      </li>
                    ))}
                    {orderStats.topProducts.length === 0 && <li className="muted small">{t('analytics.noData')}</li>}
                  </ul>
                </section>
              </>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem', marginTop: '0.8rem' }}>
              <section className="card a-card" style={{ '--i': 7 } as React.CSSProperties}>
                <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>{t('analytics.popularProducts')}</h2>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {products.map((p) => (
                    <li key={p.id} style={{ display: 'flex', gap: '0.5rem', padding: '0.3rem 0', borderBottom: '1px solid var(--border)' }}>
                      <span>{p.name}</span>
                      <span className="leader" aria-hidden="true" />
                      <span className="muted small" style={{ fontVariantNumeric: 'tabular-nums' }}>{p.views} {t('analytics.views')}</span>
                    </li>
                  ))}
                  {products.length === 0 && <li className="muted small">{t('analytics.noData')}</li>}
                </ul>
              </section>
              <section className="card a-card" style={{ '--i': 7 } as React.CSSProperties}>
                <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>{t('analytics.popularCategories')}</h2>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {categories.map((c) => (
                    <li key={c.id} style={{ display: 'flex', gap: '0.5rem', padding: '0.3rem 0', borderBottom: '1px solid var(--border)' }}>
                      <span>{c.name}</span>
                      <span className="leader" aria-hidden="true" />
                      <span className="muted small" style={{ fontVariantNumeric: 'tabular-nums' }}>{c.views} {t('analytics.views')}</span>
                    </li>
                  ))}
                  {categories.length === 0 && <li className="muted small">{t('analytics.noData')}</li>}
                </ul>
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
