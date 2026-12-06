'use client';
import CountTo from './CountTo';
import { formatPrice } from '../../lib/format';

export interface Overview {
  days: number;
  totals: { menuViews: number; qrScans: number; uniqueVisitors: number };
  series: { date: string; menuViews: number; qrScans: number; uniqueVisitors: number }[];
}
export interface PopularEntry { id: string; name: string; views: number }
export interface OrderStats {
  days: number;
  timezoneOffsetMinutes?: number;
  currency: string;
  totals: { orders: number; cancelled: number; revenue: number; avgOrderValue: number };
  statusBreakdown: Record<string, number>;
  typeBreakdown: Record<string, number>;
  peakHours: { hour: number; count: number }[];
  series: { date: string; orders: number; revenue: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
}
const STATUS_COLORS: Record<string, string> = {
  NEW: 'var(--accent)', CONFIRMED: 'var(--blue-600)', PREPARING: 'var(--amber-700)',
  READY: 'var(--green-600)', OUT_FOR_DELIVERY: 'var(--violet-600)', COMPLETED: 'var(--gray-600)', CANCELLED: 'var(--gray-400)',
};
const STATUS_KEYS = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

/**
 * Every number and chart on the analytics page, drawn from the four payloads the
 * page fetched. The page owns the period and the request; this owns the maths
 * that turns the payloads into bars, and nothing else.
 */
export default function AnalyticsBody({
  overview, orderStats, products, categories, locale, nf, dayLabel, tzName, t, days,
}: {
  overview: Overview;
  orderStats: OrderStats | null;
  products: PopularEntry[];
  categories: PopularEntry[];
  locale: string;
  nf: string;
  dayLabel: (d: string) => string;
  tzName: string;
  t: (k: string) => string;
  days: number;
}) {
  const maxOrders = Math.max(1, ...(orderStats?.series.map((r) => r.orders) ?? [1]));
  const maxRevenue = Math.max(1, ...(orderStats?.series.map((r) => r.revenue) ?? [1]));
  const maxPeak = Math.max(1, ...(orderStats?.peakHours.map((h) => h.count) ?? [1]));
  const cnt = (n: number) => <CountTo value={n} format={(x) => Math.round(x).toLocaleString(nf)} delayMs={150} />;
  const fmtMoney = (n: number) => formatPrice(n, orderStats?.currency ?? 'EGP', locale);
  const money = (n: number) => <CountTo value={n} format={(x) => fmtMoney(x)} delayMs={150} />;
  const viewsSeries = (() => {
    const byDate = new Map(overview.series.map((r) => [r.date, r.menuViews]));
    const dates = orderStats && orderStats.series.length
      ? orderStats.series.map((r) => r.date)
      : Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86400000).toISOString().slice(0, 10));
    return dates.map((date) => ({ date, menuViews: byDate.get(date) ?? 0 }));
  })();
  const viewsMax = Math.max(1, ...viewsSeries.map((r) => r.menuViews));

  return (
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
              {/* One column per day of the period, zero days included, so a single busy day reads as one column. */}
              <div style={{ display: 'flex', gap: 6, direction: 'ltr' }}>
                <div className="muted small" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: 90, textAlign: 'end', minWidth: 22, fontVariantNumeric: 'tabular-nums' }}>
                  <span>{viewsMax.toLocaleString(nf)}</span><span>0</span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90, borderBottom: '1px solid var(--border)' }}>
                    {viewsSeries.map((r, bi) => (
                      <div key={r.date} title={`${r.date}: ${r.menuViews}`} className="o-bar"
                        style={{ '--bi': bi, flex: 1, minWidth: 3, maxWidth: 28, borderRadius: '3px 3px 0 0', background: 'var(--accent, var(--accent))',
                          height: r.menuViews ? `${Math.max(6, (r.menuViews / viewsMax) * 100)}%` : 2, opacity: r.menuViews ? 0.85 : 0.25 } as React.CSSProperties} />
                    ))}
                  </div>
                  <div className="muted small" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                    <span>{dayLabel(viewsSeries[0].date)}</span><span>{dayLabel(viewsSeries[viewsSeries.length - 1].date)}</span>
                  </div>
                </div>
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
                        <div className="o-bar" style={{ flex: 1, borderRadius: 3, background: 'var(--accent, var(--accent))', height: `${Math.max(r.orders ? 6 : 2, (r.orders / maxOrders) * 100)}%`, opacity: 0.9 }} />
                        <div className="o-bar" style={{ flex: 1, borderRadius: 3, background: 'var(--green-600)', height: `${Math.max(r.revenue ? 6 : 2, (r.revenue / maxRevenue) * 100)}%`, opacity: 0.75 }} />
                      </div>
                    ))}
                  </div>
                  <div className="muted small" style={{ display: 'flex', gap: '1rem', marginTop: '0.4rem' }}>
                    <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: 'var(--accent, var(--accent))', marginInlineEnd: 4 }} />{t('analytics.orders')}</span>
                    <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: 'var(--green-600)', marginInlineEnd: 4 }} />{t('analytics.revenue')}</span>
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
                    <h2 style={{ fontSize: '1rem', marginBottom: '0.5rem' }}>{tzName ? t('analytics.peakHours').replace('{tz}', tzName) : t('analytics.peakHours').replace(/\s*\(.*\)/, '')}</h2>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 56, direction: 'ltr' }}>
                      {orderStats.peakHours.map((h) => (
                        <div key={h.hour} title={`${h.hour}:00 · ${h.count}`} className="o-bar"
                          style={{ '--bi': h.hour, flex: 1, minWidth: 2, borderRadius: 2, background: 'var(--accent, var(--accent))', height: `${Math.max(h.count ? 8 : 2, (h.count / maxPeak) * 100)}%`, opacity: 0.8 } as React.CSSProperties} />
                      ))}
                    </div>
                    <div className="muted small" style={{ display: 'flex', justifyContent: 'space-between', direction: 'ltr' }}><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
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
  );
}
