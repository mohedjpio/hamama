'use client';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { API_URL, mediaUrl } from '../../lib/api';
import { formatPriceParts } from '../../lib/format';
import { menuT } from '../../lib/i18n/menu-strings';
import type { PublicMenuData } from './MenuRenderer';
import { OrderChat } from '../OrderChat';

export type Product = PublicMenuData['menu']['categories'][number]['products'][number];

export interface CartLine {
  key: string;
  productId: string;
  name: string;
  variantId?: string;
  variantName?: string;
  modifierOptionIds: string[];
  modifiersSummary: string[];
  unitPrice: number;
  quantity: number;
}

/** What the customer last ordered, stored on their device for one-tap reorder. Ids only; names/prices are rebuilt from the live menu. */
export interface ReorderItem {
  productId: string;
  variantId: string | null;
  modifierOptionIds: string[];
  quantity: number;
}

export interface DeliveryZoneInfo {
  id: string; name: string; fee: string; minOrder: string; etaMinutes: number | null;
}

/** A guest who arrived by scanning a table's QR code. Present only on /m/[slug]?t=<token>. */
export interface TableCtx {
  token: string;
  name: string;
  /** No shift open right now: the order is held for the next shift instead of reaching the kitchen. */
  shiftOpen: boolean;
  /** The party currently seated at the table, or null when it is free. */
  sessionId: string | null;
}

export interface Props {
  slug: string;
  lang: string;
  currency: string;
  isRtl: boolean;
  colors: { bg: string; fg: string; card: string; accent: string };
  delivery?: { prepMinutes?: number | null; zones?: DeliveryZoneInfo[] };
  /** Server tells us Paymob is configured; only then offer online payment. */
  onlinePayment?: boolean;
  /** Set for a dine-in guest: no type picker, no phone, pay at the cashier. */
  table?: TableCtx | null;
  /** Live menu products, used to rebuild a stored "order again" snapshot with current names/prices/availability. */
  products: Product[];
  /** Outside opening hours: browsing stays on, cart/checkout/reorder stop. */
  closed?: boolean;
  /** Prebuilt "opens ..." line for the closed state, already localized. */
  closedLabel?: string;
}

export interface OrderingCtx {
  openFor: (p: Product) => void;
  colors: Props['colors'];
}

export const CART_KEY = (slug: string) => `menusaas-cart:${slug}`;
export const LAST_ORDER_KEY = (slug: string) => `menusaas-last-order:${slug}`;
/** The guest's name as last typed on a table order, so a second order on the same phone is one field away. */
export const GUEST_NAME_KEY = (slug: string) => `menusaas-guest-name:${slug}`;
/**
 * The last table order this device placed, one per table. Keyed by the table's
 * token so a guest who opens a different table's code never sees another
 * table's order, and the guest can still read his number after a reload.
 */
export const TABLE_ORDER_KEY = (tableToken: string) => `menusaas-table-order:${tableToken}`;

export interface TableOrderMemo {
  tableToken: string;
  /** The party's session. A strip only shows while that party is still the one seated. */
  sessionId: string | null;
  orderNumber: number;
  total: string;
  /** The order was held for the next shift, so the strip must not claim it was received. */
  queued: boolean;
  placedAt: string;
}

/** Local calendar day of a date, so yesterday's order is never shown as today's. */
export const localDay = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
/** Fired on this tab when an order is placed, so the chip updates without a reload. */
export const LAST_ORDER_EVENT = 'menusaas:last-order';

export function t(lang: string, key: string): string {
  return menuT(lang, key);
}

/** Small "+" affordance rendered inside each template's item layout. */
export function AddButton({ p, ctx, onAdd }: { p: Product; ctx: { colors: Props['colors']; closed?: boolean }; onAdd: (p: Product) => void }) {
  const needsConfig = p.variants.length > 0 || p.modifierGroups.length > 0;
  const [added, setAdded] = useState(false);
  const closed = ctx.closed === true;
  return (
    <button
      type="button"
      aria-label={needsConfig ? 'customize and add' : 'add to cart'}
      aria-disabled={closed}
      className={`ob-btn${added ? ' ob-added' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        if (closed) return; // browsing stays on; ordering waits for opening hours
        setAdded(true);
        flyToCart(e.currentTarget, ctx.colors.accent);
        onAdd(p);
        setTimeout(() => setAdded(false), 700);
      }}
      style={{
        background: ctx.colors.accent, color: ctx.colors.bg, border: 'none', borderRadius: 999,
        minWidth: 34, height: 34, fontSize: '1.15rem', fontWeight: 800, cursor: closed ? 'not-allowed' : 'pointer',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 0.6rem',
        flexShrink: 0, opacity: closed ? 0.35 : 1,
      }}
    >
      <span className="ob-content">{needsConfig ? '＋・' : '＋'}</span>
      <span className="ob-check" aria-hidden>✓</span>
    </button>
  );
}

export function linePrice(l: CartLine) { return l.unitPrice * l.quantity; }

/** Fly-to-cart: a glowing dot arcs from the tapped button to the cart bar
 *  (the add-card reference the user sent). Pure transform transitions on two
 *  nested elements (X outer, Y inner) so the path arcs; skipped entirely
 *  under prefers-reduced-motion. */
export function flyToCart(fromEl: HTMLElement | null, accent: string) {
  if (typeof window === 'undefined' || !fromEl) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = fromEl.getBoundingClientRect();
  const x = document.createElement('div');
  x.className = 'ob-fly-x';
  x.style.left = `${r.left + r.width / 2}px`;
  x.style.top = `${r.top + r.height / 2}px`;
  const dot = document.createElement('div');
  dot.className = 'ob-fly-dot';
  dot.style.background = accent;
  dot.style.boxShadow = `0 0 14px 2px ${accent}`;
  x.appendChild(dot);
  document.body.appendChild(x);
  const dx = window.innerWidth / 2 - (r.left + r.width / 2);
  const dy = (window.innerHeight - 48) - (r.top + r.height / 2);
  requestAnimationFrame(() => {
    x.style.transform = `translateX(${dx}px)`;
    dot.style.transform = `translateY(${dy}px) scale(0.35)`;
    dot.style.opacity = '0.25';
  });
  setTimeout(() => x.remove(), 640);
}

/** Price in its own pill: digits strong, currency small and apart (no misread). */
export function PriceChip({ value, currency, lang }: { value: number | string; currency: string; lang: string }) {
  const { num, sym } = formatPriceParts(value, currency, lang);
  return (
    <span className="ob-price-chip">
      <strong>{num}</strong>
      {' '}
      <small>{sym}</small>
    </span>
  );
}

export function OrderingLayer({ slug, lang, currency, isRtl, colors, delivery, onlinePayment, products, closed, closedLabel, table, children }: Props & { children: (openFor: (p: Product) => void, cartCtl: { count: number; openCart: () => void }) => React.ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [configuring, setConfiguring] = useState<Product | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CART_KEY(slug));
      if (raw) setCart(JSON.parse(raw));
    } catch { /* corrupted cart: start empty */ }
    setHydrated(true);
  }, [slug]);

  useEffect(() => {
    if (!hydrated) return;
    try { localStorage.setItem(CART_KEY(slug), JSON.stringify(cart)); } catch { /* full storage: cart still works in memory */ }
  }, [cart, hydrated, slug]);

  const openFor = (p: Product) => {
    if (closed) return; // backstop: the buttons are disabled, but never add while closed
    if (p.variants.length > 0 || p.modifierGroups.length > 0) {
      setConfiguring(p);
      return;
    }
    addLines([{
      key: `${p.id}`, productId: p.id, name: p.name,
      modifierOptionIds: [], modifiersSummary: [],
      unitPrice: Number(p.basePrice), quantity: 1,
    }]);
    setDrawerOpen(true);
  };

  const addLines = (lines: CartLine[]) => {
    setCart((prev) => {
      const next = [...prev];
      for (const line of lines) {
        const found = next.find((l) => l.key === line.key);
        if (found) found.quantity = Math.min(20, found.quantity + line.quantity);
        else next.push(line);
      }
      return next;
    });
  };

  const count = cart.reduce((n, l) => n + l.quantity, 0);
  const total = cart.reduce((n, l) => n + linePrice(l), 0);
  /* Rebuild stored reorder ids against the live menu: current names/prices, anything gone is skipped. */
  const pickName = (o: { name: string; nameEn?: string | null; nameFr?: string | null }) =>
    lang === 'fr' ? o.nameFr ?? o.nameEn ?? o.name : lang === 'ar' ? o.name : o.nameEn ?? o.name;

  const reorder = (items: ReorderItem[]): { added: number; skipped: number } => {
    const lines: CartLine[] = [];
    let skipped = 0;
    for (const it of items) {
      const p = products.find((x) => x.id === it.productId);
      if (!p) { skipped++; continue; } // product removed or no longer available
      const variant = it.variantId ? p.variants.find((v) => v.id === it.variantId) : undefined;
      if (it.variantId && !variant) { skipped++; continue; } // that variant is gone
      if (p.variants.length > 0 && !variant) { skipped++; continue; } // product now needs a variant choice
      const optById = new Map(p.modifierGroups.flatMap((g) => g.options.map((o) => [o.id, { o, g }])));
      const kept = it.modifierOptionIds.filter((id) => optById.has(id));
      let unit = p.variants.length > 0 ? Number(variant!.price) : Number(p.basePrice);
      const mods = kept.map((id) => {
        const { o, g } = optById.get(id)!;
        unit += Number(o.priceAdjustment);
        return { id, label: `${pickName(g)}: ${pickName(o)}` };
      });
      const hasConfig = Boolean(variant) || mods.length > 0;
      lines.push({
        key: hasConfig ? `${p.id}|${variant?.id ?? ''}|${mods.map((m) => m.id).sort().join(',')}` : `${p.id}`,
        productId: p.id,
        name: pickName(p),
        variantId: variant?.id,
        variantName: variant ? pickName(variant) : undefined,
        modifierOptionIds: mods.map((m) => m.id),
        modifiersSummary: mods.map((m) => m.label),
        unitPrice: unit,
        quantity: Math.min(20, Math.max(1, it.quantity)),
      });
    }
    if (lines.length > 0) addLines(lines);
    return { added: lines.length, skipped };
  };

  // The last table order on this device, shown above the menu so a reload does
  // not lose the number and the guest does not order again by mistake.
  const [lastTableOrder, setLastTableOrder] = useState<TableOrderMemo | null>(null);
  const tableToken = table ? table.token : null;
  useEffect(() => {
    if (!tableToken) { setLastTableOrder(null); return; }
    try {
      const raw = localStorage.getItem(TABLE_ORDER_KEY(tableToken));
      if (!raw) { setLastTableOrder(null); return; }
      const memo = JSON.parse(raw) as TableOrderMemo;
      const placed = new Date(memo.placedAt);
      // Same table, same party (session), and today: anything else is not this
      // guest's current order. A table freed and reseated gets a new session, so
      // the previous party's strip never greets the next one.
      const usable = memo.tableToken === tableToken
        && (memo.sessionId ?? null) === (table?.sessionId ?? null)
        && Number.isFinite(placed.getTime())
        && localDay(placed) === localDay(new Date());
      if (!usable) { localStorage.removeItem(TABLE_ORDER_KEY(tableToken)); setLastTableOrder(null); return; }
      setLastTableOrder(memo);
    } catch { setLastTableOrder(null); }
  }, [tableToken, table?.sessionId]);

  const dismissLastTableOrder = () => {
    if (tableToken) { try { localStorage.removeItem(TABLE_ORDER_KEY(tableToken)); } catch { /* fine */ } }
    setLastTableOrder(null);
  };

  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (count === 0) return;
    setPop(true);
    const id = setTimeout(() => setPop(false), 380);
    return () => clearTimeout(id);
  }, [count]);

  return (
    <>
      {lastTableOrder && (
        <div dir={isRtl ? 'rtl' : 'ltr'} role="status" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem',
          padding: '0.55rem 0.9rem', fontSize: '0.85rem', color: colors.fg,
          background: `${colors.accent}14`, borderBottom: `1px solid ${colors.accent}44`,
        }}>
          <span>
            {t(lang, 'order.tableLast')} <strong>#{lastTableOrder.orderNumber}</strong>
            {' · '}
            {t(lang, lastTableOrder.queued ? 'order.tableLastQueued' : 'order.tableLastReceived')}
          </span>
          <button type="button" onClick={dismissLastTableOrder} style={{
            background: 'none', border: 'none', color: colors.fg, opacity: 0.7,
            fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', padding: '0.2rem 0.3rem', fontFamily: 'inherit',
          }}>
            {t(lang, 'order.tableLastDismiss')}
          </button>
        </div>
      )}
      {children(openFor, { count, openCart: () => setDrawerOpen(true) })}
      {configuring && (
        <OptionsModal
          p={configuring} lang={lang} currency={currency} colors={colors}
          onClose={() => setConfiguring(null)}
          onAdd={(line) => { addLines([line]); setConfiguring(null); setDrawerOpen(true); }}
        />
      )}
      {count > 0 && !drawerOpen && (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className={pop ? 'ob-bar-pop' : undefined}
          style={{
            position: 'fixed', bottom: '1.1rem', insetInline: '1rem', margin: '0 auto', maxWidth: 480,
            background: colors.accent, color: colors.bg, border: 'none', borderRadius: 14,
            padding: '0.85rem 1.2rem', fontSize: '1rem', fontWeight: 800, cursor: 'pointer',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            boxShadow: '0 6px 24px rgba(0,0,0,0.25)', zIndex: 40,
          }}
        >
          <span>{t(lang, 'order.viewCart')} ({count})</span>
          <PriceChip value={total} currency={currency} lang={lang} />
        </button>
      )}
      {drawerOpen && (
        <CartDrawer
          slug={slug} cart={cart} setCart={setCart} lang={lang} currency={currency}
          isRtl={isRtl} colors={colors} delivery={delivery} onlinePayment={onlinePayment}
          closed={closed} closedLabel={closedLabel} table={table}
          onTableOrderPlaced={setLastTableOrder}
          onClose={() => setDrawerOpen(false)}
        />
      )}
      <LastOrderChip slug={slug} lang={lang} colors={colors} closed={closed} onReorder={reorder} openCart={() => setDrawerOpen(true)} />
    </>
  );
}

// Options modal + cart drawer/checkout load on first use, not with the menu page.
const OptionsModal = dynamic(() => import('./ordering-sheets').then((m) => m.OptionsModal), { ssr: false });
const CartDrawer = dynamic(() => import('./ordering-sheets').then((m) => m.CartDrawer), { ssr: false });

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
          background: order.paymentStatus === 'PAID' ? '#1e8449' + '1c' : order.paymentStatus === 'FAILED' ? '#c0392b1c' : '#b9770e1c',
          color: order.paymentStatus === 'PAID' ? '#1e8449' : order.paymentStatus === 'FAILED' ? '#c0392b' : '#b9770e',
        }}>
          {t(lang, 'order.payState')}: {t(lang, payKey)}
        </p>
      )}
      {status === 'CANCELLED' && (
        <span style={{
          display: 'inline-block', background: '#c0392b1c', color: '#c0392b',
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
          color: '#c0392b', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', textDecoration: 'underline',
        }}>
          {t(lang, 'order.cancelOrder')}
        </button>
      )}
      {confirmingCancel && status === 'NEW' && (
        <div style={{ marginTop: '0.7rem', padding: '0.6rem', borderRadius: 10, border: '1.5px solid #c0392b55' }}>
          <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700 }}>{t(lang, 'order.cancelConfirm')}</p>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', justifyContent: 'center' }}>
            <button type="button" onClick={cancel} disabled={cancelling} style={{
              background: '#c0392b', color: '#fff', border: 'none', borderRadius: 8,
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
      {cancelError && <p role="alert" style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: '#c0392b', fontWeight: 700 }}>{cancelError}</p>}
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
function LastOrderChip({ slug, lang, colors, closed, onReorder, openCart }: {
  slug: string; lang: string; colors: Props['colors']; closed?: boolean;
  onReorder: (items: ReorderItem[]) => { added: number; skipped: number };
  openCart: () => void;
}) {
  const [last, setLast] = useState<{ orderNumber: number; phone: string; items?: ReorderItem[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    const read = () => {
      try {
        const raw = localStorage.getItem(LAST_ORDER_KEY(slug));
        if (raw) setLast(JSON.parse(raw));
      } catch { /* no last order */ }
    };
    read();
    window.addEventListener('focus', read);
    window.addEventListener(LAST_ORDER_EVENT, read);
    return () => {
      window.removeEventListener('focus', read);
      window.removeEventListener(LAST_ORDER_EVENT, read);
    };
  }, [slug]);

  if (!last) return null;
  return (
    <div style={{ position: 'fixed', top: '0.8rem', insetInlineEnd: '0.8rem', zIndex: 40 }}>
      <button type="button" onClick={() => setOpen((o) => !o)} style={{
        background: colors.card, color: colors.accent, border: `1.5px solid ${colors.accent}55`,
        borderRadius: 999, padding: '0.35rem 0.9rem', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer',
        boxShadow: '0 2px 10px rgba(0,0,0,0.15)',
      }}>
        #{last.orderNumber}
      </button>
      {open && (
        <div style={{
          // the theme's card colour can carry alpha; layering it over the page colour
          // keeps the popup solid, so the menu never shows through the status list
          marginTop: '0.4rem', background: `linear-gradient(${colors.card}, ${colors.card}), ${colors.bg}`, color: colors.fg, borderRadius: 12,
          padding: '0.8rem', boxShadow: '0 6px 24px rgba(0,0,0,0.2)', minWidth: 190, textAlign: 'center',
        }}>
          <OrderStatus slug={slug} orderNumber={last.orderNumber} phone={last.phone} lang={lang} colors={colors} />
          {last.items && last.items.length > 0 && !closed && (
            <button type="button" onClick={() => {
              const { added, skipped } = onReorder(last.items!);
              if (added === 0) { setNote(t(lang, 'order.reorderNone')); return; }
              if (skipped > 0) { setNote(t(lang, 'order.reorderPartial')); return; } // cart bar is visible behind; keep the note readable
              setNote('');
              setOpen(false);
              openCart();
            }} style={{
              display: 'block', width: '100%', marginTop: '0.6rem', background: colors.accent, color: colors.bg,
              border: 'none', borderRadius: 8, padding: '0.45rem 0.6rem', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer',
            }}>
              {t(lang, 'order.orderAgain')}
            </button>
          )}
          {note && <p style={{ fontSize: '0.75rem', color: colors.accent, margin: '0.45rem 0 0', lineHeight: 1.4 }}>{note}</p>}
          <button type="button" onClick={() => { try { localStorage.removeItem(LAST_ORDER_KEY(slug)); } catch { /* ignore */ } setLast(null); }}
            style={{ background: 'none', border: 'none', fontSize: '0.75rem', opacity: 0.6, cursor: 'pointer', marginTop: '0.5rem', color: 'inherit' }}>
            {t(lang, 'order.dismiss')}
          </button>
        </div>
      )}
    </div>
  );
}
