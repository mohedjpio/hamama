'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL, mediaUrl } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { OrderChat } from '../OrderChat';
import { t, PriceChip, type Props } from './ordering';
import { LAST_ORDER_EVENT } from './ordering';

/**
 * Where a guest lands after ordering: the order's number, its state, and the
 * courier when one is on the way. Polls the public tracking endpoint.
 */

/* ---------------- Order status (confirmation + returning customer) ---------------- */


interface OrderLookup {
  status: string; type: 'DELIVERY' | 'PICKUP';
  courierName: string | null; courierPhone: string | null; courierPhotoUrl?: string | null;
  paymentMethod?: 'CASH' | 'ONLINE'; paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
}

export function OrderStatus({ slug, orderNumber, phone, lang, colors, onPaymentState }: {
  slug: string; orderNumber: number; phone: string; lang: string; colors: Props['colors'];
  onPaymentState?: (state: { paymentMethod?: string; paymentStatus?: string }) => void;
}) {
  const [order, setOrder] = useState<OrderLookup | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [chatToken, setChatToken] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/public/menus/${slug}/orders/${orderNumber}?phone=${encodeURIComponent(phone)}`);
      if (res.ok) {
        const data = await res.json();
        setOrder(data);
        // The token only comes back while the thread is open; keep the last one
        // so a finished order does not lose its transcript mid-view.
        if (data.chatToken) setChatToken(data.chatToken);
        onPaymentState?.({ paymentMethod: data.paymentMethod, paymentStatus: data.paymentStatus });
      }
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void refresh(); }, [orderNumber]);

  // Live follow: poll while the order is still moving.
  const done = order?.status === 'COMPLETED' || order?.status === 'CANCELLED';
  // While an online payment is pending the customer is watching for it: poll
  // faster than the ordinary status follow.
  const paymentMoving = order?.paymentMethod === 'ONLINE' && order?.paymentStatus === 'PENDING';
  useEffect(() => {
    if (done) return;
    const id = setInterval(() => { void refresh(); }, paymentMoving ? 3000 : 15000);
    return () => clearInterval(id);
  }, [done, orderNumber, paymentMoving]);

  const status = order?.status ?? null;
  const steps = order?.type === 'PICKUP'
    ? ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED']
    : ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'];
  const current = status ? steps.indexOf(status) : -1;

  const payKey = order?.paymentStatus
    ? `order.pay${order.paymentStatus === 'UNPAID' ? 'Unpaid' : order.paymentStatus === 'PENDING' ? 'Pending' : order.paymentStatus === 'PAID' ? 'Paid' : 'Failed'}`
    : null;

  const cancel = async () => {
    setCancelling(true);
    setCancelError('');
    try {
      const res = await fetch(`${API_URL}/public/menus/${slug}/orders/${orderNumber}/cancel`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ customerPhone: phone }),
      });
      if (!res.ok) {
        let code = '';
        try { code = (await res.json())?.code ?? ''; } catch { /* ignore */ }
        if (code === 'ORDER_NOT_CANCELLABLE') setCancelError(t(lang, 'order.cancelStarted'));
        else if (code === 'ORDER_ALREADY_PAID' || code === 'ORDER_PAYMENT_PENDING') setCancelError(t(lang, 'order.cancelContact'));
        else setCancelError(t(lang, 'order.cancelFailed'));
      }
    } catch {
      setCancelError(t(lang, 'order.cancelFailed'));
    } finally {
      setCancelling(false);
      setConfirmingCancel(false);
      void refresh();
    }
  };

  return (
    <div style={{ marginTop: '0.9rem' }}>
      {order?.paymentMethod === 'ONLINE' && payKey && (
        <p role="status" style={{
          display: 'inline-block', margin: '0 0 0.5rem', borderRadius: 999,
          padding: '0.3rem 0.9rem', fontWeight: 800, fontSize: '0.85rem',
          background: order.paymentStatus === 'PAID' ? 'var(--green-1c)' : order.paymentStatus === 'FAILED' ? 'var(--red-1c)' : 'var(--amber-1c)',
          color: order.paymentStatus === 'PAID' ? 'var(--green-800)' : order.paymentStatus === 'FAILED' ? 'var(--red-600)' : 'var(--amber-600)',
        }}>
          {t(lang, 'order.payState')}: {t(lang, payKey)}
        </p>
      )}
      {status === 'CANCELLED' && (
        <span style={{
          display: 'inline-block', background: 'var(--red-1c)', color: 'var(--red-600)',
          borderRadius: 999, padding: '0.35rem 1rem', fontWeight: 800, fontSize: '0.9rem',
        }}>
          {t(lang, 'order.status.CANCELLED')}
        </span>
      )}
      {status && status !== 'CANCELLED' && (
        <ol aria-label={t(lang, 'order.tracking')} style={{
          listStyle: 'none', margin: '0.4rem 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.15rem',
        }}>
          {steps.map((step, i) => {
            const reached = i <= current;
            const isCurrent = i === current;
            return (
              <li key={step} style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', padding: '0.18rem 0' }}>
                <span aria-hidden style={{
                  width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
                  background: reached ? colors.accent : 'transparent',
                  border: `2px solid ${reached ? colors.accent : colors.fg + '44'}`,
                  boxShadow: isCurrent ? `0 0 0 4px ${colors.accent}26` : 'none',
                  transition: 'background 240ms, border-color 240ms, box-shadow 240ms',
                }} />
                <span style={{
                  fontSize: '0.88rem', fontWeight: isCurrent ? 800 : reached ? 600 : 400,
                  opacity: reached ? 1 : 0.55,
                }}>
                  {t(lang, `order.status.${step}`)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {status === 'OUT_FOR_DELIVERY' && (order?.courierPhone || order?.courierPhotoUrl || order?.courierName) && (
        <div style={{
          marginTop: '0.7rem', padding: '0.7rem 0.9rem', borderRadius: 12,
          background: `${colors.accent}12`, border: `1.5px solid ${colors.accent}44`,
        }}>
          <p style={{ margin: 0, fontWeight: 800, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            {order.courierPhotoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={mediaUrl(order.courierPhotoUrl) ?? undefined} alt={order.courierName ?? ''} width={40} height={40}
                  data-testid="courier-photo" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }} />
              : '🛵'}
            <span>{t(lang, 'order.courierTitle')}{order.courierName ? ` · ${order.courierName}` : ''}</span>
          </p>
          {order.courierPhone && <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
            <a href={`tel:${order.courierPhone}`} dir="ltr" style={{
              flex: 1, textAlign: 'center', background: colors.accent, color: colors.bg,
              borderRadius: 9, padding: '0.45rem', fontWeight: 700, textDecoration: 'none', fontSize: '0.88rem',
            }}>
              {t(lang, 'order.callCourier')}
            </a>
            <a href={`https://wa.me/${order.courierPhone.replace(/[^0-9]/g, '')}`} target="_blank" rel="noreferrer" dir="ltr" style={{
              flex: 1, textAlign: 'center', border: `1.5px solid ${colors.accent}`, color: colors.accent,
              borderRadius: 9, padding: '0.45rem', fontWeight: 700, textDecoration: 'none', fontSize: '0.88rem',
            }}>
              {t(lang, 'order.whatsappCourier')}
            </a>
          </div>}
        </div>
      )}
      {chatToken && !done && (
        <div style={{ marginTop: '0.7rem' }}>
          <OrderChat path={`/public/order-chat/${chatToken}`} />
        </div>
      )}
      {status === 'NEW' && order?.paymentStatus !== 'PAID' && order?.paymentStatus !== 'PENDING' && !confirmingCancel && (
        <button type="button" onClick={() => { setConfirmingCancel(true); setCancelError(''); }} style={{
          display: 'block', margin: '0.7rem auto 0', background: 'none', border: 'none',
          color: 'var(--red-600)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', textDecoration: 'underline',
        }}>
          {t(lang, 'order.cancelOrder')}
        </button>
      )}
      {confirmingCancel && status === 'NEW' && (
        <div style={{ marginTop: '0.7rem', padding: '0.6rem', borderRadius: 10, border: '1.5px solid var(--red-55)' }}>
          <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700 }}>{t(lang, 'order.cancelConfirm')}</p>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', justifyContent: 'center' }}>
            <button type="button" onClick={cancel} disabled={cancelling} style={{
              background: 'var(--red-600)', color: 'var(--white)', border: 'none', borderRadius: 8,
              padding: '0.4rem 0.9rem', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer',
            }}>
              {cancelling ? '…' : t(lang, 'order.cancelYes')}
            </button>
            <button type="button" onClick={() => setConfirmingCancel(false)} disabled={cancelling} style={{
              background: 'none', border: `1.5px solid ${colors.fg}44`, color: 'inherit', borderRadius: 8,
              padding: '0.4rem 0.9rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer',
            }}>
              {t(lang, 'order.cancelNo')}
            </button>
          </div>
        </div>
      )}
      {cancelError && <p role="alert" style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--red-600)', fontWeight: 700 }}>{cancelError}</p>}
      <button type="button" onClick={refresh} disabled={loading} style={{
        display: 'block', margin: '0.6rem auto 0', background: 'none', border: `1.5px solid ${colors.accent}`,
        color: colors.accent, borderRadius: 9, padding: '0.4rem 1rem', cursor: 'pointer', fontWeight: 700,
      }}>
        {loading ? '…' : t(lang, 'order.refreshStatus')}
      </button>
    </div>
  );
}

/** Small persistent chip so a returning customer can follow their last order. */
