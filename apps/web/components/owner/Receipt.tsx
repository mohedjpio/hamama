'use client';
import { formatPrice } from '../../lib/format';
import { dirOf } from '../../lib/i18n/core';
import { useI18n } from '../I18n';

export interface ReceiptOrder {
  orderNumber: number;
  type: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  customerName: string;
  subtotal: string;
  deliveryFee: string;
  /** Money taken off at the till. Absent or zero prints no line. */
  discountAmount?: string | null;
  total: string;
  currency: string;
  createdAt: string;
  courierName: string | null;
  paymentMethod?: 'CASH' | 'ONLINE';
  paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
  collectedMethod?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | null;
  items: { id: string; productName: string; variantName: string | null; quantity: number; lineTotal: string }[];
}

/**
 * The check the cashier prints when an order is delivered: 80mm thermal width,
 * black on white, no customer phone (the slip leaves the shop with the courier).
 */
export default function Receipt({ order, restaurantName, logoUrl }: { order: ReceiptOrder; restaurantName: string; logoUrl?: string | null }) {
  const { t, locale } = useI18n();
  const money = (v: string) => formatPrice(String(v), order.currency, locale);
  const paidOnline = order.paymentMethod === 'ONLINE' && order.paymentStatus === 'PAID';
  return (
    <div
      className="receipt"
      dir={dirOf(locale)}
      style={{
        width: '72mm', background: 'var(--white)', color: 'var(--black)', padding: '2mm',
        fontFamily: "'Receipt Arabic', ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: '11px', lineHeight: 1.5,
      }}
    >
      {logoUrl && (
        <img
          src={logoUrl}
          alt=""
          // A logo whose file is gone must not print a broken box over the name.
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
          style={{
            display: 'block', margin: '0 auto 1.5mm', width: '24mm', maxHeight: '24mm', objectFit: 'contain',
            // A thermal head prints black dots only: a luminance threshold, not a grey wash.
            // Anything darker than ~60% lightness becomes solid black, the rest stays white.
            filter: 'grayscale(1) brightness(0.8) contrast(6)',
          }}
        />
      )}
      <div style={{ textAlign: 'center', fontWeight: 800, fontSize: '14px' }}>{restaurantName}</div>
      <div style={{ textAlign: 'center' }}>{t('receipt.title')}</div>
      <div style={{ borderTop: '1px dashed var(--black)', margin: '2mm 0' }} />
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>#{order.orderNumber}</span>
        <span>{new Date(order.createdAt).toLocaleString(locale)}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{t(order.type === 'DELIVERY' ? 'orders.delivery' : order.type === 'DINE_IN' ? 'orders.dineIn' : 'orders.pickup')}</span>
        <span>{order.customerName}</span>
      </div>
      {order.type === 'DELIVERY' && order.courierName && (
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{t('orders.courier')}</span>
          <span>{order.courierName}</span>
        </div>
      )}
      <div style={{ borderTop: '1px dashed var(--black)', margin: '2mm 0' }} />
      {order.items.map((i) => (
        <div key={i.id} style={{ marginBottom: '1mm' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '2mm' }}>
            <span>{i.quantity} × {i.productName}{i.variantName ? ` (${i.variantName})` : ''}</span>
            <span style={{ whiteSpace: 'nowrap' }}>{money(i.lineTotal)}</span>
          </div>
        </div>
      ))}
      <div style={{ borderTop: '1px dashed var(--black)', margin: '2mm 0' }} />
      {/* Same rule as the server's check: the subtotal only shows when it differs
          from the total, so a fee-free order does not print one number twice. */}
      {Number(order.subtotal) !== Number(order.total) && (
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{t('receipt.subtotal')}</span>
          <span>{money(order.subtotal)}</span>
        </div>
      )}
      {Number(order.deliveryFee) > 0 && (
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{t('orders.deliveryFee')}</span>
          <span>{money(order.deliveryFee)}</span>
        </div>
      )}
      {Number(order.discountAmount ?? 0) > 0 && (
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{t('receipt.discount')}</span>
          <span>-{money(String(order.discountAmount))}</span>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '13px' }}>
        <span>{t('orders.total')}</span>
        <span>{money(order.total)}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{t('receipt.paidBy')}</span>
        <span>
          {paidOnline ? t('method.ONLINE') : order.collectedMethod ? t(`method.${order.collectedMethod}`) : t('receipt.unpaid')}
        </span>
      </div>
      <div style={{ borderTop: '1px dashed var(--black)', margin: '2mm 0' }} />
      <div style={{ textAlign: 'center' }}>{t('receipt.thanks')}</div>
    </div>
  );
}
