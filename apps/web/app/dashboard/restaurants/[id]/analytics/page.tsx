'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { useI18n } from '../../../../../components/I18n';
import AnalyticsBody, { type Overview, type OrderStats, type PopularEntry } from '../../../../../components/owner/AnalyticsBody';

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

  const empty = overview !== null && overview.totals.menuViews === 0 && overview.totals.qrScans === 0
    && (orderStats === null || (orderStats.totals.orders === 0 && orderStats.totals.cancelled === 0));
  const nf = locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
  // The restaurant's clock, written the way the owner set it: GMT+2.
  const tzName = (() => {
    const offset = orderStats?.timezoneOffsetMinutes;
    if (offset === undefined) return '';
    if (offset === 0) return 'GMT';
    const sign = offset < 0 ? '-' : '+';
    const abs = Math.abs(offset);
    return `GMT${sign}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : ''}`;
  })();
  const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(nf, { timeZone: 'UTC', day: 'numeric', month: 'long' });
  const periodText = orderStats && orderStats.series.length
    ? t('analytics.period').replace('{n}', String(orderStats.days)).replace('{from}', dayLabel(orderStats.series[0].date)).replace('{to}', dayLabel(orderStats.series[orderStats.series.length - 1].date))
    : '';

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
        {periodText && <p className="muted small" data-testid="analytics-period" style={{ margin: '-0.4rem 0 0.8rem' }}>{periodText}</p>}
        {error && <p role="alert" className="small" style={{ color: '#b3261e' }}>{error}</p>}
        {empty && <div className="card"><p className="muted" style={{ margin: 0 }}>{t('analytics.noData')}</p></div>}
        {overview && !empty && (
          <AnalyticsBody
            overview={overview} orderStats={orderStats} products={products} categories={categories}
            locale={locale} nf={nf} dayLabel={dayLabel} tzName={tzName} t={t} days={days}
          />
        )}
      </main>
    </>
  );
}
