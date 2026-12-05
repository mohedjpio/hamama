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

type Period = 'today' | 'week' | 'month' | 'custom';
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
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // The fields read day/month/year, the one shape this screen uses. The value
  // sent to the API is the ISO date behind it.
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const parseDay = (text: string) => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
    if (!m) return '';
    const [, d, mo, y] = m;
    const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const probe = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(probe.getTime()) && probe.getUTCDate() === Number(d) ? iso : '';
  };
  const badFrom = fromText.trim() !== '' && from === '';
  const badTo = toText.trim() !== '' && to === '';
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    // A custom range is only asked for once both ends are chosen.
    if (period === 'custom' && (!from || !to)) return () => { live = false; };
    const qs = period === 'custom'
      ? `period=custom&from=${from}&to=${to}`
      : `period=${period}`;
    apiFetch<Payload>(`/restaurants/${restaurantId}/reports/currencies?${qs}`, { token: token() })
      .then((r) => { if (live) setData(r); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [restaurantId, period, from, to]);

  const lines = data?.currencies ?? [];
  const money = (v: number, cur: string) => formatPrice(v, cur, locale);
  // One date shape on the whole screen: day/month/year, the Egyptian habit,
  // whatever the browser's own date widget happens to render.
  const day = (iso?: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };

  return (
    <section className="card" style={{ padding: '1rem 1.1rem', marginTop: '1rem' }} data-testid="currency-breakdown">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0 }}>{t('currency.title')}</h3>
          <p className="muted small" style={{ margin: '0.25rem 0 0' }}>{t('currency.lead')}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.35rem' }} role="tablist">
          {(['today', 'week', 'month', 'custom'] as Period[]).map((p) => (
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

      {period === 'custom' && (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          <label className="small muted" htmlFor="currency-from">{t('currency.from')}</label>
          <input id="currency-from" type="text" inputMode="numeric" placeholder="DD/MM/YYYY" className="input"
            aria-invalid={badFrom} value={fromText}
            onChange={(e) => { setFromText(e.target.value); setFrom(parseDay(e.target.value)); }} />
          <label className="small muted" htmlFor="currency-to">{t('currency.to')}</label>
          <input id="currency-to" type="text" inputMode="numeric" placeholder="DD/MM/YYYY" className="input"
            aria-invalid={badTo} value={toText}
            onChange={(e) => { setToText(e.target.value); setTo(parseDay(e.target.value)); }} />
          {(badFrom || badTo) && <span className="small" style={{ color: 'var(--danger, #b91c1c)' }}>{t('currency.dateHint')}</span>}
        </div>
      )}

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
                  <span>{t('currency.range')}: <span dir="ltr">{day(data?.period.from)} → {day(data?.period.to)}</span></span>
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
