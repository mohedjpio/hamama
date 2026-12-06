'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '../../../../../../lib/api';
import { formatPrice } from '../../../../../../lib/format';
import { useI18n } from '../../../../../../components/I18n';

interface DayReport {
  date: string; timezoneOffsetMinutes: number; currency: string;
  orders: number; amount: number;
  byType: { type: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number }[];
  channels?: { channel: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number; share: number }[];
  byMethod: { method: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE'; count: number; amount: number }[];
}

/** إحصائيات: today's money, split by delivery/pickup and by how it was paid. Printable. */
export default function OrdersStatsPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();
  const [date, setDate] = useState('');
  const [data, setData] = useState<DayReport | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      setData(await apiFetch<DayReport>(`/restaurants/${restaurantId}/reports/day${date ? `?date=${date}` : ''}`, { token: token() }));
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    }
  }, [restaurantId, date, t]);
  useEffect(() => { void load(); }, [load]);

  const money = (v: number) => (data ? formatPrice(String(v), data.currency, locale) : '');

  return (
    <main className="print-page" style={{ maxWidth: 760, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>{t('orders.tabStats')}</h1>
        <div className="no-print" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ padding: '0.35rem 0.5rem' }} />
          <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 1rem' }} onClick={() => window.print()}>{t('orders.print')}</button>
        </div>
      </div>

      {err && <p role="alert" style={{ color: 'var(--red-600)' }}>{err}</p>}
      {!data && !err && <p className="muted small">{t('common.loading')}</p>}
      {data && (
        <>
          <p className="muted small" style={{ margin: '0.2rem 0 0.6rem' }}>{t('orders.reportFor')} {data.date}</p>
          <section className="card" style={{ padding: '0.9rem 1rem' }}>
            <div className="muted small">{t('orders.incomeToday')}</div>
            <div style={{ fontSize: '1.9rem', fontWeight: 800 }}>{money(data.amount)}</div>
            <div className="muted small">{data.orders} {t('orders.ordersCount')}</div>
          </section>

          <section className="card" style={{ padding: '0.9rem 1rem', marginTop: '0.6rem' }}>
            <strong>{t('orders.byType')}</strong>
            {data.byType.map((x) => (
              <div key={x.type} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', padding: '0.35rem 0', borderBottom: '1px solid #00000012' }}>
                <span>{t(x.type === 'DELIVERY' ? 'orders.delivery' : x.type === 'DINE_IN' ? 'orders.dineIn' : 'orders.pickup')} <span className="muted small">({x.count})</span></span>
                <strong>{money(x.amount)}</strong>
              </div>
            ))}
          </section>

          {/* Channel split: owner and manager only, so it only renders when the API sends it. */}
          {data.channels && (
            <section className="card" style={{ padding: '0.9rem 1rem', marginTop: '0.6rem' }} data-testid="day-channels">
              <strong>{t('orders.channels')}</strong>
              {data.channels.map((c) => (
                <div key={c.channel} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', padding: '0.35rem 0', borderBottom: '1px solid #00000012' }}>
                  <span>
                    {t(c.channel === 'DELIVERY' ? 'orders.delivery' : c.channel === 'DINE_IN' ? 'orders.dineIn' : 'orders.pickup')}
                    {' '}<span className="muted small">({c.count} · {c.share}%)</span>
                  </span>
                  <strong>{money(c.amount)}</strong>
                </div>
              ))}
            </section>
          )}

          <section className="card" style={{ padding: '0.9rem 1rem', marginTop: '0.6rem' }}>
            <strong>{t('orders.byMethod')}</strong>
            {data.byMethod.length === 0 && <p className="muted small" style={{ margin: '0.3rem 0 0' }}>{t('orders.nothingToday')}</p>}
            {data.byMethod.map((x) => (
              <div key={x.method} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', padding: '0.35rem 0', borderBottom: '1px solid #00000012' }}>
                <span>{t(`method.${x.method}`)} <span className="muted small">({x.count})</span></span>
                <strong>{money(x.amount)}</strong>
              </div>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
