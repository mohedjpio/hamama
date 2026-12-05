'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { useI18n } from '../I18n';

interface CurrencyLine {
  currency: string;
  sales: number;
  orders: number;
  avgOrderValue: number;
  byMethod: { method: string; count: number; amount: number }[];
  byType: { type: string; count: number; amount: number }[];
}
interface Payload {
  period: { kind: string; from: string; to: string };
  currencies: CurrencyLine[];
}

type Period = 'today' | 'week' | 'month';
const token = () => localStorage.getItem('accessToken')!;

/**
 * The dashboard's currency analysis. One line per currency that has orders on
 * record, each labelled with the currency stored on those orders. There is no
 * combined total: two currencies are two kinds of money and adding them gives a
 * number that means nothing, so when there is more than one the lines sit side
 * by side and say so.
 */
export default function CurrencyBreakdown({ restaurantId }: { restaurantId: string }) {
  const { t, locale } = useI18n();
  const [period, setPeriod] = useState<Period>('today');
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    apiFetch<Payload>(`/restaurants/${restaurantId}/reports/currencies?period=${period}`, { token: token() })
      .then((r) => { if (live) setData(r); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [restaurantId, period]);

  const lines = data?.currencies ?? [];
  const money = (v: number, cur: string) => formatPrice(v, cur, locale);

  return (
    <section className="card" style={{ padding: '1rem 1.1rem', marginTop: '1rem' }} data-testid="currency-breakdown">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0 }}>{t('currency.title')}</h3>
          <p className="muted small" style={{ margin: '0.25rem 0 0' }}>{t('currency.lead')}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.35rem' }} role="tablist">
          {(['today', 'week', 'month'] as Period[]).map((p) => (
            <button
              key={p}
              role="tab"
              aria-selected={period === p}
              className={period === p ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
              onClick={() => setPeriod(p)}
            >
              {t(`currency.period.${p}`)}
            </button>
          ))}
        </div>
      </div>

      {failed && <p className="muted small" style={{ marginTop: '0.75rem' }}>{t('currency.failed')}</p>}
      {!failed && lines.length === 0 && (
        <p className="muted small" style={{ marginTop: '0.75rem' }}>{t('currency.empty')}</p>
      )}

      {lines.length > 0 && (
        <>
          {lines.length > 1 && (
            <p className="small" style={{ margin: '0.75rem 0 0', fontWeight: 600 }}>{t('currency.separate')}</p>
          )}
          <div style={{ display: 'grid', gap: '0.75rem', marginTop: '0.75rem' }}>
            {lines.map((line) => (
              <div key={line.currency} className="currency-line" data-currency={line.currency}
                style={{ border: '1px solid var(--line, #e5e7eb)', borderRadius: 12, padding: '0.75rem 0.9rem' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '1.05rem' }}>{line.currency}</strong>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800 }}>{money(line.sales, line.currency)}</span>
                </div>
                <div className="muted small" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '0.15rem' }}>
                  <span>{t('currency.orders')}: {line.orders}</span>
                  <span>{t('currency.avg')}: {money(line.avgOrderValue, line.currency)}</span>
                  <span>{t('currency.range')}: {data?.period.from} → {data?.period.to}</span>
                </div>
                <div style={{ display: 'grid', gap: '0.5rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginTop: '0.6rem' }}>
                  <div>
                    <div className="muted small">{t('currency.byMethod')}</div>
                    {line.byMethod.length === 0 && <div className="small">{t('currency.none')}</div>}
                    {line.byMethod.map((m) => (
                      <div key={m.method} className="small" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <span>{m.method}</span><span>{money(m.amount, line.currency)} · {m.count}</span>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="muted small">{t('currency.byType')}</div>
                    {line.byType.length === 0 && <div className="small">{t('currency.none')}</div>}
                    {line.byType.map((m) => (
                      <div key={m.type} className="small" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <span>{t(`orders.type.${m.type}`) === `orders.type.${m.type}` ? m.type : t(`orders.type.${m.type}`)}</span>
                        <span>{money(m.amount, line.currency)} · {m.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
