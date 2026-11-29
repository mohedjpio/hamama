'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import Nav from '../../../../../components/Nav';
import { apiFetch } from '../../../../../lib/api';
import { useI18n } from '../../../../../components/I18n';

interface Overview {
  days: number;
  totals: { menuViews: number; qrScans: number; uniqueVisitors: number };
  series: { date: string; menuViews: number; qrScans: number; uniqueVisitors: number }[];
}
interface PopularEntry { id: string; name: string; views: number }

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
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [o, p, c] = await Promise.all([
        apiFetch<Overview>(`/restaurants/${restaurantId}/analytics/overview?days=${days}`, { token: token() }),
        apiFetch<PopularEntry[]>(`/restaurants/${restaurantId}/analytics/popular-products?days=${days}`, { token: token() }),
        apiFetch<PopularEntry[]>(`/restaurants/${restaurantId}/analytics/popular-categories?days=${days}`, { token: token() }),
      ]);
      setOverview(o); setProducts(p); setCategories(c); setError('');
    } catch (e) {
      if ((e as { status?: number }).status === 401) { router.push('/login'); return; }
      setError(t('errors.GENERIC'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, days]);
  useEffect(() => { void load(); }, [load]);

  const maxViews = Math.max(1, ...(overview?.series.map((r) => r.menuViews) ?? [1]));
  const empty = overview !== null && overview.totals.menuViews === 0 && overview.totals.qrScans === 0;

  return (
    <>
      <Nav />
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
              ] as const).map(([label, n]) => (
                <div key={label} className="card" style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '1.7rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{n.toLocaleString(locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US')}</div>
                  <div className="muted small">{label}</div>
                </div>
              ))}
            </div>

            <section className="card" style={{ marginTop: '0.8rem' }}>
              <h2 style={{ fontSize: '1rem', marginBottom: '0.6rem' }}>{t('analytics.perDay')}</h2>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90, direction: 'ltr' }}>
                {overview.series.map((r) => (
                  <div key={r.date} title={`${r.date}: ${r.menuViews}`}
                    style={{ flex: 1, minWidth: 3, borderRadius: 3, background: 'var(--accent, #c14e1d)',
                      height: `${Math.max(4, (r.menuViews / maxViews) * 100)}%`, opacity: 0.85 }} />
                ))}
              </div>
            </section>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.8rem', marginTop: '0.8rem' }}>
              <section className="card">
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
              <section className="card">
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
