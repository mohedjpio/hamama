'use client';
import { useState } from 'react';
import { formatPrice } from '../../lib/format';
import { OrderChat } from '../OrderChat';
import CourierEditor from './CourierEditor';
import type { CourierAccount, Order, Status } from './types';

/**
 * One order on the till board: its number and status, the customer, the items,
 * the money, and every action a cashier can take on it. It owns only which edit
 * trail or chat is open; the page owns the data and the requests.
 *
 * It takes a callback per action on purpose. The actions belong to the page -
 * they call the API and reload the list - and a card that reached for them
 * itself would be a second place that knows how an order is changed.
 */

export const COLLECT_METHODS = ['CASH', 'CARD', 'INSTAPAY', 'EWALLET'] as const;

const NEXT_ACTIONS: Record<Status, { to: Status; labelKey: string }[]> = {
  NEW: [{ to: 'CONFIRMED', labelKey: 'orders.confirm' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  CONFIRMED: [{ to: 'PREPARING', labelKey: 'orders.prepare' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  PREPARING: [{ to: 'READY', labelKey: 'orders.ready' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  READY: [{ to: 'OUT_FOR_DELIVERY', labelKey: 'orders.outForDelivery' }, { to: 'COMPLETED', labelKey: 'orders.complete' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  OUT_FOR_DELIVERY: [{ to: 'COMPLETED', labelKey: 'orders.complete' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  COMPLETED: [],
  CANCELLED: [],
};

const STATUS_COLORS: Record<Status, string> = {
  NEW: 'var(--accent)', CONFIRMED: 'var(--blue-600)', PREPARING: 'var(--amber-700)',
  READY: 'var(--green-600)', OUT_FOR_DELIVERY: 'var(--violet-600)', COMPLETED: 'var(--gray-600)', CANCELLED: 'var(--gray-400)',
};

export default function OrderCard({
  order: o, index, isNew, busy, payMethod, onPayMethod, locale, t, restaurantId, role, token,
  couriers, canMute, isCashier, onCollect, onAct, onCancel, onPrint, onEdit, onDiscount, onReload,
}: {
  order: Order;
  index: number;
  isNew: boolean;
  busy: boolean;
  payMethod: typeof COLLECT_METHODS[number];
  onPayMethod: (m: typeof COLLECT_METHODS[number]) => void;
  locale: 'ar' | 'en' | 'fr';
  t: (key: string) => string;
  restaurantId: string;
  role: string | null;
  token: () => string;
  couriers: CourierAccount[];
  canMute: boolean;
  isCashier: boolean;
  onCollect: (method: typeof COLLECT_METHODS[number]) => void;
  onAct: (to: Status) => void;
  onCancel: () => void;
  onPrint: () => void;
  onEdit: () => void;
  onDiscount: () => void;
  onReload: () => Promise<void>;
}) {
  const [chatFor, setChatFor] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);

  return (
            <article className={'o-order' + (isNew ? ' o-order-new' : '')} style={{
              '--i': Math.min(index, 8),
              background: 'var(--card, var(--white))', borderRadius: 14, padding: '1rem',
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
              borderInlineStart: `4px solid ${STATUS_COLORS[o.status]}`,
            } as React.CSSProperties}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.55rem' }}>
                  <strong style={{ fontSize: '1.15rem' }}>#{o.orderNumber}</strong>
                  <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>{ago(o.createdAt, t)}</span>
                  <span style={{ fontSize: '0.8rem', background: 'var(--black-10)', borderRadius: 6, padding: '0.1rem 0.5rem' }}>
                    {o.type === 'DINE_IN'
                      ? `${t('orders.dineIn')}${o.tableLabel ? ` · ${o.tableLabel}` : ''}`
                      : t(o.type === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup')}{o.deliveryZone ? ` · ${o.deliveryZone}` : ''}
                  </span>
                  {o.paymentMethod === 'ONLINE' && (
                    <span style={{
                      fontSize: '0.78rem', borderRadius: 6, padding: '0.1rem 0.5rem', fontWeight: 800,
                      background: o.paymentStatus === 'PAID' ? 'var(--green-1c)' : o.paymentStatus === 'FAILED' ? 'var(--red-1c)' : 'var(--amber-1c)',
                      color: o.paymentStatus === 'PAID' ? 'var(--green-800)' : o.paymentStatus === 'FAILED' ? 'var(--red-600)' : 'var(--amber-600)',
                    }}>
                      {t('orders.payOnline')} · {t(`orders.pay.${o.paymentStatus ?? 'UNPAID'}`)}
                    </span>
                  )}
                  {o.paymentMethod === 'CASH' && (
                    <span style={{ fontSize: '0.78rem', background: 'var(--black-10)', borderRadius: 6, padding: '0.1rem 0.5rem', fontWeight: 700, opacity: 0.75 }}>
                      {t('orders.payCash')}
                    </span>
                  )}
                </div>
                <span style={{ color: STATUS_COLORS[o.status], fontWeight: 800, fontSize: '0.85rem' }}>
                  {o.delayed && (
                    <span style={{ background: 'var(--red-600)', color: 'var(--white)', borderRadius: 6, padding: '0.1rem 0.5rem', fontSize: '0.75rem', marginInlineEnd: '0.4rem' }}>
                      ⏱ {t('orders.delayed')}
                    </span>
                  )}
                  {t(`orders.status.${o.status}`)}
                </span>
              </div>

              <div style={{ marginTop: '0.6rem', fontSize: '0.92rem' }}>
                <strong>{o.customerName}</strong>{' '}
                {/* A table order has no phone to call: the guest is in the room. */}
                {o.type !== 'DINE_IN' && (o.customerPhone ? (
                  <a href={`tel:${o.customerPhone}`} dir="ltr" style={{ color: 'var(--accent)', fontWeight: 700, textDecoration: 'none' }}>
                    {o.customerPhone}
                  </a>
                ) : (
                  <span className="muted small">🔒 {t('orders.phoneHidden')}</span>
                ))}
                {o.customerAddress && <p style={{ margin: '0.2rem 0 0', opacity: 0.85 }}>{o.customerAddress}</p>}
                {o.customerNotes && (
                  <p style={{ margin: '0.3rem 0 0', fontSize: '0.84rem', background: '#b4530914', borderRadius: 8, padding: '0.35rem 0.6rem' }}>
                    {t('orders.notes')}: {o.customerNotes}
                  </p>
                )}
              </div>

              <ul style={{ listStyle: 'none', margin: '0.7rem 0 0', padding: '0.6rem 0 0', borderTop: '1px solid #00000012', display: 'grid', gap: '0.3rem' }}>
                {o.items.map((it) => (
                  <li key={it.id} style={{ fontSize: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <span>{it.quantity}× {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}</span>
                      <span style={{ opacity: 0.75 }}>{formatPrice(it.lineTotal, o.currency, locale)}</span>
                    </div>
                    {it.modifiers.map((m, i) => (
                      <p key={i} style={{ fontSize: '0.78rem', opacity: 0.6, margin: '0.1rem 0 0 1rem' }}>+ {m.group}: {m.option}</p>
                    ))}
                  </li>
                ))}
              </ul>

              {o.editLogs && o.editLogs.length > 0 && (
                <div style={{ marginTop: '0.5rem' }}>
                  <button type="button" onClick={() => setHistoryFor((cur) => (cur ? null : o.id))} aria-expanded={historyFor !== null}
                    style={{ background: '#2563eb14', color: '#1d4ed8', border: 'none', borderRadius: 6, padding: '0.15rem 0.55rem', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
                    ✎ {t('orders.editedBadge')} ({o.editLogs.length})
                  </button>
                  {historyFor && (
                    <ul data-testid="edit-history" style={{ listStyle: 'none', margin: '0.4rem 0 0', padding: '0.5rem 0.7rem', background: '#2563eb0a', borderRadius: 8, display: 'grid', gap: '0.5rem', fontSize: '0.8rem' }}>
                      {[...o.editLogs].reverse().map((l) => (
                        <li key={l.id}>
                          <strong>{new Date(l.at).toLocaleString(locale === 'ar' ? 'ar-EG' : locale)}</strong>{l.actor ? ` · ${t('orders.editedBy')} ${l.actor.name}` : ''}
                          {l.changes.map((c, i) => (
                            <div key={i} style={{ marginTop: '0.15rem' }}>
                              <span style={{ opacity: 0.7 }}>{t(`orders.ef_${c.field}`)}:</span>{' '}
                              <span style={{ textDecoration: 'line-through', opacity: 0.6, whiteSpace: 'pre-line' }}>{editVal(c.field, c.from, t) || '-'}</span>{' → '}
                              <span style={{ fontWeight: 700, whiteSpace: 'pre-line' }}>{editVal(c.field, c.to, t) || '-'}</span>
                            </div>
                          ))}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {o.collectedMethod && (
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.82rem', fontWeight: 700, color: 'var(--green-600)' }}>
                  ✓ {t('orders.collected')}: {t(`method.${o.collectedMethod}`)}
                </p>
              )}

              {o.type === 'DELIVERY' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                <CourierEditor restaurantId={restaurantId} role={role} order={o} token={token} couriers={couriers} onSaved={onReload} locked={isCashier && o.status === 'OUT_FOR_DELIVERY'} />
              )}

              {o.courierUserId && (
                <>
                  <button type="button" className="btn btn-ghost" style={{ marginTop: '0.5rem', padding: '0.25rem 0.6rem', fontSize: '0.85rem' }}
                    onClick={() => setChatFor((cur) => (cur ? null : o.id))}>
                    💬 {t('chat.title')}
                  </button>
                  {chatFor && (
                    <OrderChat path={`/restaurants/${restaurantId}/orders/${o.id}/chat`} authToken={token}
                      mutePath={canMute ? `/restaurants/${restaurantId}/orders/${o.id}/chat/mute` : undefined}
                      onClose={() => setChatFor(null)} />
                  )}
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.7rem', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div>
                  {o.type === 'DELIVERY' && Number(o.deliveryFee) > 0 && (
                    <p style={{ margin: 0, fontSize: '0.78rem', opacity: 0.65 }}>
                      {t('orders.deliveryFee')}: {formatPrice(o.deliveryFee, o.currency, locale)}
                    </p>
                  )}
                  {Number(o.discountAmount ?? 0) > 0 && (
                    <p style={{ margin: 0, fontSize: '0.78rem', fontWeight: 800, color: 'var(--green-600)' }} data-testid={`discount-line-${o.orderNumber}`}>
                      {t('orders.discountOnOrder')}: -{formatPrice(String(o.discountAmount), o.currency, locale)}
                    </p>
                  )}
                  <strong>{t('orders.total')}: {formatPrice(o.total, o.currency, locale)}</strong>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {o.paymentMethod === 'CASH' && !o.collectedMethod && o.status !== 'CANCELLED' && (
                    <span style={{ display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
                      <select value={payMethod} onChange={(e) => onPayMethod(e.target.value as typeof COLLECT_METHODS[number])}
                        aria-label={t('orders.collect')}
                        style={{ padding: '0.35rem 0.4rem', borderRadius: 8, border: '1px solid var(--black-22)', fontSize: '0.82rem' }}>
                        {COLLECT_METHODS.map((m) => <option key={m} value={m}>{t(`method.${m}`)}</option>)}
                      </select>
                      <button type="button" className="till-btn till-btn-calm" disabled={busy} onClick={() => onCollect(payMethod)} style={{
                        padding: '0.45rem 0.85rem', borderRadius: 9, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
                        border: 'none', background: 'var(--green-600)', color: 'var(--white)', opacity: busy ? 0.6 : 1,
                      }}>
                        {t('orders.collect')}
                      </button>
                    </span>
                  )}
                  {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                    <button type="button" className="btn btn-ghost" data-testid={`edit-order-${o.orderNumber}`} style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem' }} onClick={() => onEdit()}>
                      ✎ {t('orders.edit')}
                    </button>
                  )}
                  {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && !o.collectedMethod && (
                    <button type="button" className="btn btn-ghost" data-testid={`discount-order-${o.orderNumber}`} style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem' }} onClick={() => onDiscount()}>
                      − {t('orders.discount')}
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost" style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem' }} onClick={() => onPrint()}>
                    🖨 {t('orders.print')}
                  </button>
                  {isCashier && o.paymentStatus === 'PAID' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                    <span className="muted small" style={{ alignSelf: 'center' }}>{t('orders.paidCancelManager')}</span>
                  )}
                  {NEXT_ACTIONS[o.status].filter((a) => !(isCashier && a.to === 'CANCELLED' && o.paymentStatus === 'PAID')).map((a) => (
                    <button key={a.to} type="button" className={a.to === 'CANCELLED' ? 'till-btn till-btn-calm' : 'till-btn'} disabled={busy} onClick={() => (a.to === 'CANCELLED' ? onCancel() : onAct(a.to))} style={{
                      padding: '0.45rem 0.95rem', borderRadius: 9, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
                      border: a.to === 'CANCELLED' ? '1.5px solid var(--red-55)' : 'none',
                      background: a.to === 'CANCELLED' ? 'transparent' : 'var(--accent)',
                      color: a.to === 'CANCELLED' ? 'var(--red-600)' : 'var(--white)',
                      opacity: busy ? 0.6 : 1,
                    }}>
                      {t(a.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
            </article>
  );
}

/** Edit-log values are stored as plain strings; type and payment method are shown in the viewer's language. */
function editVal(field: string, v: string, t: (k: string) => string): string {
  if (field === 'type') return t(v === 'DELIVERY' ? 'orders.delivery' : v === 'DINE_IN' ? 'orders.dineIn' : 'orders.pickup');
  if (field === 'paymentMethod') return t(v === 'CASH' ? 'orders.payCash' : 'orders.payOnline');
  return v;
}

function ago(iso: string, t: (k: string) => string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return t('orders.now');
  if (mins < 60) return `${mins} ${t('orders.minutesAgo')}`;
  return `${Math.floor(mins / 60)} ${t('orders.hoursAgo')} ${mins % 60 ? `${mins % 60} ${t('orders.minutesAgo')}` : ''}`.trim();
}
