'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '../../../../../../lib/api';
import { formatPrice } from '../../../../../../lib/format';
import { useI18n } from '../../../../../../components/I18n';

interface ItemsReport {
  date: string; timezoneOffsetMinutes: number; currency: string;
  items: { name: string; variant: string | null; quantity: number; amount: number }[];
  totalQuantity: number; totalAmount: number;
  deliveryFees: { count: number; amount: number };
  grandTotal: number;
}

/** إحصائيات الأصناف: how much of each item sold today. Printable. */
export default function OrdersItemsPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();
  const [date, setDate] = useState('');
  const [data, setData] = useState<ItemsReport | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      setData(await apiFetch<ItemsReport>(`/restaurants/${restaurantId}/reports/items${date ? `?date=${date}` : ''}`, { token: token() }));
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    }
  }, [restaurantId, date, t]);
  useEffect(() => { void load(); }, [load]);

  const money = (v: number) => (data ? formatPrice(String(v), data.currency, locale) : '');

  return (
    <main className="print-page" style={{ maxWidth: 760, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>{t('orders.tabItems')}</h1>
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
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ textAlign: 'start', color: '#6b7280' }}>
                  <th style={{ textAlign: 'start', padding: '0.3rem 0', fontWeight: 700 }}>{t('orders.itemName')}</th>
                  <th style={{ textAlign: 'start', padding: '0.3rem 0', fontWeight: 700 }}>{t('orders.itemQty')}</th>
                  <th style={{ textAlign: 'start', padding: '0.3rem 0', fontWeight: 700 }}>{t('orders.itemAmount')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={`${i.name}-${i.variant ?? ''}`} style={{ borderTop: '1px solid #00000012' }}>
                    <td style={{ padding: '0.35rem 0' }}>{i.name}{i.variant ? ` · ${i.variant}` : ''}</td>
                    <td style={{ padding: '0.35rem 0', fontWeight: 700 }}>{i.quantity}</td>
                    <td style={{ padding: '0.35rem 0' }}>{money(i.amount)}</td>
                  </tr>
                ))}
                {data.items.length === 0 && (
                  <tr><td colSpan={3} className="muted small" style={{ padding: '0.6rem 0' }}>{t('orders.nothingToday')}</td></tr>
                )}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: '2px solid var(--black-22)', fontWeight: 800 }}>
                  <td style={{ padding: '0.45rem 0' }}>{t('orders.itemTotals')}</td>
                  <td style={{ padding: '0.45rem 0' }}>{data.totalQuantity}</td>
                  <td style={{ padding: '0.45rem 0' }}>{money(data.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>

            {/* Delivery fees are money, but they belong to no item: kept apart so the page adds up. */}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', marginTop: '0.7rem', paddingTop: '0.55rem', borderTop: '2px solid var(--black-22)', fontSize: '0.9rem' }}>
              <span>{t('orders.deliveryFees')} <span className="muted small">({data.deliveryFees.count})</span></span>
              <span style={{ fontWeight: 700 }}>{money(data.deliveryFees.amount)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', marginTop: '0.3rem', fontSize: '1rem' }}>
              <span style={{ fontWeight: 800 }}>{t('orders.withDeliveryFees')}</span>
              <span style={{ fontWeight: 800 }}>{money(data.grandTotal)}</span>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
