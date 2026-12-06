'use client';
import { useEffect, useMemo, useState } from 'react';
import { API_URL, mediaUrl } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { GUEST_NAME_KEY, LAST_ORDER_EVENT, LAST_ORDER_KEY, OrderStatus, PriceChip, TABLE_ORDER_KEY, flyToCart, linePrice, t } from './ordering';
import type { CartLine, Product, Props, TableCtx, TableOrderMemo } from './ordering';

import { Stepper, stepBtn } from './options-modal';

/* ---------------- Cart drawer + checkout ---------------- */

export function CartDrawer({ slug, cart, setCart, lang, currency, isRtl, colors, delivery, onlinePayment, closed, closedLabel, table, onClose, onTableOrderPlaced }: {
  slug: string; cart: CartLine[]; setCart: (c: CartLine[]) => void;
  lang: string; currency: string; isRtl: boolean; colors: Props['colors'];
  delivery?: Props['delivery']; onlinePayment?: boolean; onClose: () => void;
  closed?: boolean; closedLabel?: string; table?: TableCtx | null;
  /** Lets the menu show the order number above it once this drawer closes. */
  onTableOrderPlaced?: (memo: TableOrderMemo) => void;
}) {
  // A guest who scanned a table code: dine-in only, one name field, pay at the cashier.
  const isTable = !!table;
  const zones = delivery?.zones ?? [];
  const [zoneId, setZoneId] = useState('');
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [form, setForm] = useState({ name: '', phone: '', type: 'DELIVERY' as 'DELIVERY' | 'PICKUP', address: '', notes: '', paymentMethod: 'CASH' as 'CASH' | 'ONLINE' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [placed, setPlaced] = useState<{ orderNumber: number; total: string; queued?: boolean; paymentMethod?: string; paymentStatus?: string; paymentUrl?: string | null } | null>(null);

  // Remember the guest's name on this device (per restaurant), prefilled next time.
  useEffect(() => {
    if (!isTable) return;
    try {
      const saved = localStorage.getItem(GUEST_NAME_KEY(slug));
      if (saved) setForm((f) => (f.name ? f : { ...f, name: saved }));
    } catch { /* storage blocked: the field just starts empty */ }
  }, [isTable, slug]);

  const total = cart.reduce((n, l) => n + linePrice(l), 0);
  const selectedZone = zones.find((z) => z.id === zoneId);
  const deliveryFee = form.type === 'DELIVERY' && selectedZone ? Number(selectedZone.fee) : 0;
  const grandTotal = total + deliveryFee;
  const minOrderShort = selectedZone && total < Number(selectedZone.minOrder) ? Number(selectedZone.minOrder) : 0;

  const setQty = (key: string, qty: number) => {
    if (qty <= 0) { setCart(cart.filter((l) => l.key !== key)); return; }
    setCart(cart.map((l) => (l.key === key ? { ...l, quantity: Math.min(20, qty) } : l)));
  };

  const validate = () => {
    const e: Record<string, string> = {};
    // Name only, for a table order: 2-24 characters, any script. Single words,
    // spaces and Arabic-Indic digits are all fine; only length is checked.
    const name = form.name.trim();
    if (isTable ? name.length < 2 || name.length > 24 : name.length < 2) e.name = t(lang, isTable ? 'order.tableErrName' : 'order.errName');
    if (isTable) { setErrors(e); return Object.keys(e).length === 0; }
    const digits = form.phone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) e.phone = t(lang, 'order.errPhone');
    if (form.type === 'DELIVERY' && form.address.trim().length < 5) e.address = t(lang, 'order.errAddress');
    if (form.type === 'DELIVERY' && zones.length > 0 && !zoneId) e.zone = t(lang, 'order.errZone');
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      if (isTable) {
        const guestName = form.name.trim();
        const res = await fetch(`${API_URL}/public/tables/${encodeURIComponent(table!.token)}/orders`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            guestName,
            notes: form.notes.trim() || undefined,
            items: cart.map((l) => ({
              productId: l.productId, variantId: l.variantId,
              modifierOptionIds: l.modifierOptionIds, quantity: l.quantity,
            })),
          }),
        });
        if (res.status === 429) { setSubmitError(t(lang, 'order.rateLimited')); return; }
        if (!res.ok) {
          let code = '';
          try { code = (await res.json())?.code ?? ''; } catch { /* ignore */ }
          if (code === 'TABLE_NOT_FOUND') setSubmitError(t(lang, 'order.tableGone'));
          else if (code === 'RESTAURANT_CLOSED') setSubmitError(t(lang, 'order.closed'));
          else setSubmitError(t(lang, 'order.failed'));
          return;
        }
        const body = await res.json();
        setPlaced(body);
        try { localStorage.setItem(GUEST_NAME_KEY(slug), guestName); } catch { /* fine */ }
        // Keep the number on this device, one per table, so a reload does not
        // wipe it and the guest does not order the same thing twice.
        const memo: TableOrderMemo = {
          tableToken: table!.token,
          sessionId: body.sessionId ?? null,
          orderNumber: body.orderNumber,
          total: String(body.total),
          queued: body.queued === true,
          placedAt: new Date().toISOString(),
        };
        try { localStorage.setItem(TABLE_ORDER_KEY(table!.token), JSON.stringify(memo)); } catch { /* fine */ }
        onTableOrderPlaced?.(memo);
        setCart([]);
        setStep('done');
        return;
      }
      const res = await fetch(`${API_URL}/public/menus/${slug}/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((l) => ({
            productId: l.productId, variantId: l.variantId,
            modifierOptionIds: l.modifierOptionIds, quantity: l.quantity,
          })),
          type: form.type,
          customerName: form.name.trim(),
          customerPhone: form.phone.trim(),
          customerAddress: form.type === 'DELIVERY' ? form.address.trim() : undefined,
          customerNotes: form.notes.trim() || undefined,
          ...(form.type === 'DELIVERY' && zoneId ? { deliveryZoneId: zoneId } : {}),
          paymentMethod: form.paymentMethod,
        }),
      });
      if (res.status === 429) { setSubmitError(t(lang, 'order.rateLimited')); return; }
      if (!res.ok) {
        let code = '';
        try { code = (await res.json())?.code ?? ''; } catch { /* ignore */ }
        if (code === 'MIN_ORDER_NOT_MET') setSubmitError(t(lang, 'order.minOrder'));
        else if (code === 'RESTAURANT_CLOSED') setSubmitError(t(lang, 'order.closed'));
        else if (code === 'DELIVERY_ZONE_REQUIRED' || code === 'DELIVERY_ZONE_INVALID') setSubmitError(t(lang, 'order.errZone'));
        else setSubmitError(t(lang, 'order.failed'));
        return;
      }
      const body = await res.json();
      setPlaced(body);
      try {
        localStorage.setItem(LAST_ORDER_KEY(slug), JSON.stringify({
          orderNumber: body.orderNumber,
          phone: form.phone.trim(),
          // ids only; reorder rebuilds names/prices from the live menu
          items: cart.map((l) => ({
            productId: l.productId,
            variantId: l.variantId ?? null,
            modifierOptionIds: l.modifierOptionIds,
            quantity: l.quantity,
          })),
        }));
        // wake the pinned order chip in this tab, not only on the next visit
        window.dispatchEvent(new Event(LAST_ORDER_EVENT));
      } catch { /* fine */ }
      setCart([]);
      setStep('done');
      // Online payment: hand the browser to the Paymob checkout. The done
      // step stays behind as a fallback with a Pay-now button.
      if (body.paymentUrl) window.location.assign(body.paymentUrl);
    } catch {
      setSubmitError(t(lang, 'order.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const input = (key: keyof typeof form, label: string, opts?: { textarea?: boolean; dir?: string; required?: boolean }) => (
    <label style={{ display: 'block', marginTop: '0.7rem' }}>
      <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>
        {label}{opts?.required ? ' *' : ''}
      </span>
      {opts?.textarea ? (
        <textarea value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} rows={2} style={fieldStyle(colors, !!errors[key])} />
      ) : (
        <input value={form[key]} dir={opts?.dir} onChange={(e) => setForm({ ...form, [key]: e.target.value })} style={fieldStyle(colors, !!errors[key])} />
      )}
      {errors[key] && <span role="alert" style={{ color: 'var(--red-600)', fontSize: '0.78rem' }}>{errors[key]}</span>}
    </label>
  );

  return (
    <div role="dialog" aria-modal="true" onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 50,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
    }}>
      <div onClick={(e) => e.stopPropagation()} dir={isRtl ? 'rtl' : 'ltr'} style={{
        background: colors.card, color: colors.fg, width: '100%', maxWidth: 480,
        borderRadius: '18px 18px 0 0', padding: '1.2rem', maxHeight: '88vh', overflowY: 'auto',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 800 }}>
            {isTable ? `${t(lang, 'order.tableFor')} · ${table!.name}` : step === 'done' ? t(lang, 'order.placedTitle') : step === 'checkout' ? t(lang, 'order.checkout') : t(lang, 'order.cart')}
          </h3>
          <button type="button" onClick={onClose} aria-label="close" style={{ background: 'none', border: 'none', fontSize: '1.3rem', cursor: 'pointer', color: colors.fg }}>✕</button>
        </div>

        {step === 'cart' && (
          <>
            {cart.length === 0 && <p style={{ opacity: 0.65, marginTop: '1rem' }}>{t(lang, 'order.empty')}</p>}
            {cart.map((l) => (
              <div key={l.key} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', padding: '0.65rem 0', borderBottom: `1px solid ${colors.fg}12` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontWeight: 700, fontSize: '0.95rem' }}>{l.name}{l.variantName ? ` · ${l.variantName}` : ''}</p>
                  {l.modifiersSummary.map((m) => <p key={m} style={{ fontSize: '0.78rem', opacity: 0.65 }}>{m}</p>)}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.35rem' }}>
                    <Stepper value={l.quantity} isRtl={isRtl} onMinus={() => setQty(l.key, l.quantity - 1)} onPlus={() => setQty(l.key, l.quantity + 1)} />
                    <button type="button" onClick={() => setQty(l.key, 0)} style={{ ...stepBtn, fontSize: '0.8rem', opacity: 0.6 }}>{t(lang, 'order.remove')}</button>
                  </div>
                </div>
                <strong style={{ color: colors.accent, whiteSpace: 'nowrap' }}>{formatPrice(linePrice(l), currency, lang)}</strong>
              </div>
            ))}
            {cart.length > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.05rem', marginTop: '0.9rem' }}>
                  <span>{t(lang, 'order.total')}</span>
                  <span style={{ color: colors.accent }}>{formatPrice(total, currency, lang)}</span>
                </div>
                <button type="button" onClick={() => setStep('checkout')} disabled={closed}
                  style={{ ...primaryBtn(colors), opacity: closed ? 0.45 : 1, cursor: closed ? 'not-allowed' : 'pointer' }}>
                  {t(lang, 'order.checkout')}
                </button>
                {closed && (
                  <p style={{ margin: '0.4rem 0 0', fontSize: '0.8rem', fontWeight: 700, color: colors.accent, textAlign: 'center' }}>
                    {t(lang, 'menu.closedBanner')}{closedLabel ? ` · ${closedLabel}` : ''}
                  </p>
                )}
              </>
            )}
          </>
        )}

        {step === 'checkout' && (
          <>
            {isTable && (
              <>
                {input('name', t(lang, 'order.tableName'), { required: true })}
                {input('notes', t(lang, 'order.notes'), { textarea: true })}
                <p style={{ fontSize: '0.82rem', opacity: 0.7, marginTop: '0.7rem' }}>{t(lang, 'order.tablePayAtCashier')}</p>
              </>
            )}
            {!isTable && (<div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem' }}>
              {(['DELIVERY', 'PICKUP'] as const).map((kind) => (
                <button key={kind} type="button" onClick={() => setForm({ ...form, type: kind })} style={{
                  flex: 1, padding: '0.6rem', borderRadius: 10, cursor: 'pointer', fontWeight: 700,
                  border: `2px solid ${form.type === kind ? colors.accent : colors.fg + '33'}`,
                  background: form.type === kind ? `${colors.accent}14` : 'transparent', color: colors.fg,
                }}>
                  {t(lang, kind === 'DELIVERY' ? 'order.delivery' : 'order.pickup')}
                </button>
              ))}
            </div>)}
            {!isTable && (<>
            {input('name', t(lang, 'order.name'), { required: true })}
            {input('phone', t(lang, 'order.phone'), { required: true, dir: 'ltr' })}
            {form.type === 'DELIVERY' && input('address', t(lang, 'order.address'), { required: true, textarea: true })}
            {form.type === 'DELIVERY' && zones.length > 0 && (
              <div style={{ marginTop: '0.7rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{t(lang, 'order.zone')} *</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.4rem' }}>
                  {zones.map((z) => (
                    <button key={z.id} type="button" onClick={() => setZoneId(z.id)} style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem',
                      padding: '0.55rem 0.7rem', borderRadius: 10, cursor: 'pointer', fontWeight: 600,
                      border: `2px solid ${zoneId === z.id ? colors.accent : colors.fg + '33'}`,
                      background: zoneId === z.id ? `${colors.accent}14` : 'transparent', color: colors.fg,
                    }}>
                      <span>{z.name}{z.etaMinutes ? <span style={{ fontWeight: 400, fontSize: '0.78rem', opacity: 0.6 }}> · ~{z.etaMinutes} {t(lang, 'orders.minutesAgo')}</span> : null}</span>
                      <span style={{ color: colors.accent }}>{Number(z.fee) === 0 ? t(lang, 'order.free') : formatPrice(Number(z.fee), currency, lang)}</span>
                    </button>
                  ))}
                </div>
                {errors.zone && <span role="alert" style={{ color: 'var(--red-600)', fontSize: '0.78rem' }}>{errors.zone}</span>}
                {minOrderShort > 0 && (
                  <p role="alert" style={{ color: 'var(--red-600)', fontSize: '0.8rem', marginTop: '0.35rem' }}>
                    {t(lang, 'order.minOrder')} {formatPrice(minOrderShort, currency, lang)}
                  </p>
                )}
              </div>
            )}
            {input('notes', t(lang, 'order.notes'), { textarea: true })}
            {onlinePayment ? (
              <div style={{ marginTop: '0.7rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{t(lang, 'order.payMethod')}</span>
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem' }} role="radiogroup" aria-label={t(lang, 'order.payMethod')}>
                  {(['CASH', 'ONLINE'] as const).map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={form.paymentMethod === m}
                      onClick={() => setForm({ ...form, paymentMethod: m })} style={{
                        flex: 1, padding: '0.6rem', borderRadius: 10, cursor: 'pointer', fontWeight: 700,
                        border: `2px solid ${form.paymentMethod === m ? colors.accent : colors.fg + '33'}`,
                        background: form.paymentMethod === m ? `${colors.accent}14` : 'transparent', color: colors.fg,
                      }}>
                      {t(lang, m === 'CASH' ? 'order.payCash' : 'order.payOnline')}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p style={{ fontSize: '0.8rem', opacity: 0.6, marginTop: '0.7rem' }}>{t(lang, 'order.payOnDelivery')}</p>
            )}
            </>)}
            {submitError && <p role="alert" style={{ color: 'var(--red-600)', fontSize: '0.85rem', marginTop: '0.5rem' }}>{submitError}</p>}
            {deliveryFee > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', marginTop: '0.7rem', opacity: 0.85 }}>
                <span>{t(lang, 'order.deliveryFee')}{selectedZone ? ` (${selectedZone.name})` : ''}</span>
                <span>{formatPrice(deliveryFee, currency, lang)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, marginTop: '0.9rem' }}>
              <span>{t(lang, 'order.total')}</span>
              <span style={{ color: colors.accent }}>{formatPrice(grandTotal, currency, lang)}</span>
            </div>
            <button type="button" disabled={submitting || minOrderShort > 0} onClick={submit} style={{ ...primaryBtn(colors), opacity: (submitting || minOrderShort > 0) ? 0.6 : 1 }}>
              {submitting
                ? (form.paymentMethod === 'ONLINE' && !isTable ? t(lang, 'order.payRedirecting') : t(lang, 'order.placing'))
                : isTable ? t(lang, 'order.tablePlace') : (form.paymentMethod === 'ONLINE' ? t(lang, 'order.payNow') : t(lang, 'order.placeOrder'))}
            </button>
          </>
        )}

        {step === 'done' && placed && (
          <div style={{ textAlign: 'center', padding: '1.4rem 0' }}>
            <p style={{ fontSize: '2.2rem' }} aria-hidden>{placed.queued ? '⏳' : '✓'}</p>
            <p style={{ fontWeight: 800, fontSize: '1.15rem' }}>
              {placed.queued ? t(lang, 'order.tableQueuedTitle') : isTable ? t(lang, 'order.tablePlacedTitle') : t(lang, 'order.placedBody')}
            </p>
            {placed.queued && <p style={{ marginTop: '0.5rem', fontSize: '0.88rem', opacity: 0.75 }}>{t(lang, 'order.tableQueuedBody')}</p>}
            <p style={{ marginTop: '0.6rem', fontSize: '1.6rem', fontWeight: 800, color: colors.accent }}>
              #{placed.orderNumber}
            </p>
            <p style={{ marginTop: '0.3rem' }}>{formatPrice(placed.total, currency, lang)}</p>
            {isTable && !placed.queued && (
              <p style={{ marginTop: '0.5rem', fontSize: '0.88rem', opacity: 0.75 }}>{t(lang, 'order.tablePayAtCashier')}</p>
            )}
            {placed.paymentUrl && (
              <a href={placed.paymentUrl} style={{ ...primaryBtn(colors), display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: '0.9rem' }}>
                {t(lang, 'order.payNow')}
              </a>
            )}
            {!isTable && <p style={{ fontSize: '0.82rem', opacity: 0.65, marginTop: '0.8rem' }}>{t(lang, 'order.placedHint')}</p>}
            {!isTable && <OrderStatus slug={slug} orderNumber={placed.orderNumber} phone={form.phone} lang={lang} colors={colors} />}
          </div>
        )}
      </div>
    </div>
  );
}

function fieldStyle(colors: Props['colors'], invalid: boolean): React.CSSProperties {
  return {
    width: '100%', marginTop: '0.25rem', padding: '0.55rem 0.7rem', borderRadius: 9,
    border: `1.5px solid ${invalid ? 'var(--red-600)' : colors.fg + '33'}`, background: 'transparent',
    color: colors.fg, fontSize: '0.95rem', fontFamily: 'inherit',
  };
}

function primaryBtn(colors: Props['colors']): React.CSSProperties {
  return {
    width: '100%', marginTop: '0.9rem', background: colors.accent, color: colors.bg,
    border: 'none', borderRadius: 10, padding: '0.8rem', fontWeight: 800, fontSize: '1rem', cursor: 'pointer',
  };
}
