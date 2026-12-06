'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '../../../../../../lib/api';
import { formatPrice } from '../../../../../../lib/format';
import { useI18n } from '../../../../../../components/I18n';

type Method = 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE';
interface Row {
  id: string; orderNumber: number; status: 'COMPLETED' | 'CANCELLED';
  type: 'DELIVERY' | 'PICKUP'; customerName: string; customerPhone: string | null;
  total: string; currency: string; createdAt: string;
  paymentMethod?: 'CASH' | 'ONLINE'; paymentStatus?: string;
  collectedMethod?: Method | null;
}

const METHODS: Method[] = ['CASH', 'CARD', 'INSTAPAY', 'EWALLET', 'ONLINE'];

/** السجل: finished orders, filtered by delivery/pickup and by how the money came in. */
export default function OrdersHistoryPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [type, setType] = useState<'' | 'DELIVERY' | 'PICKUP'>('');
  const [method, setMethod] = useState<'' | Method>('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    const qs = new URLSearchParams({ scope: 'history', limit: '100' });
    if (type) qs.set('type', type);
    if (method) qs.set('method', method);
    try {
      setRows(await apiFetch<Row[]>(`/restaurants/${restaurantId}/orders?${qs.toString()}`, { token: token() }));
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
      setRows([]);
    }
  }, [restaurantId, type, method, t]);
  useEffect(() => { void load(); }, [load]);

  const chip = (active: boolean): React.CSSProperties => ({
    padding: '0.3rem 0.8rem', borderRadius: 999, cursor: 'pointer', fontWeight: 700, fontSize: '0.82rem',
    border: `1.5px solid ${active ? 'var(--accent)' : 'var(--black-22)'}`,
    background: active ? 'var(--accent-14)' : 'transparent', color: 'inherit',
  });

  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
      <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>{t('orders.tabHistory')}</h1>

      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.8rem' }}>
        <button type="button" style={chip(type === '')} onClick={() => setType('')}>{t('orders.filterAll')}</button>
        <button type="button" style={chip(type === 'DELIVERY')} onClick={() => setType('DELIVERY')}>{t('orders.delivery')}</button>
        <button type="button" style={chip(type === 'PICKUP')} onClick={() => setType('PICKUP')}>{t('orders.pickup')}</button>
      </div>
      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
        <button type="button" style={chip(method === '')} onClick={() => setMethod('')}>{t('orders.filterAllMethods')}</button>
        {METHODS.map((m) => (
          <button key={m} type="button" style={chip(method === m)} onClick={() => setMethod(m)}>{t(`method.${m}`)}</button>
        ))}
      </div>

      {err && <p role="alert" style={{ color: 'var(--red-600)', marginTop: '0.7rem' }}>{err}</p>}
      {!rows && <p className="muted small" style={{ marginTop: '0.7rem' }}>{t('common.loading')}</p>}
      {rows && rows.length === 0 && !err && <p className="muted small" style={{ marginTop: '0.7rem' }}>{t('orders.historyEmpty')}</p>}

      <div style={{ display: 'grid', gap: '0.5rem', marginTop: '0.8rem' }}>
        {(rows ?? []).map((o) => {
          const paid = o.paymentMethod === 'ONLINE' && o.paymentStatus === 'PAID';
          const how = paid ? t('method.ONLINE') : o.collectedMethod ? t(`method.${o.collectedMethod}`) : t('receipt.unpaid');
          return (
            <article key={o.id} className="card" style={{ padding: '0.7rem 0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
                <strong>#{o.orderNumber}</strong>
                <span className="muted small">{new Date(o.createdAt).toLocaleString(locale)}</span>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.35rem', fontSize: '0.82rem' }}>
                <span className="chip">{t(o.type === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup')}</span>
                <span className="chip">{how}</span>
                <span className="chip" style={{ color: o.status === 'CANCELLED' ? 'var(--gray-400)' : 'var(--gray-600)' }}>
                  {t(o.status === 'CANCELLED' ? 'orders.cancelledChip' : 'orders.completedChip')}
                </span>
                <span>{o.customerName}</span>
              </div>
              <div style={{ marginTop: '0.35rem', fontWeight: 800 }}>{formatPrice(o.total, o.currency, locale)}</div>
            </article>
          );
        })}
      </div>
    </main>
  );
}
