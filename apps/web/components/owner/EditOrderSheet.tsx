'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { API_URL, apiFetch } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { useI18n } from '../I18n';
import { NoEditPassword, useEditPasswordSet } from './EditPasswordUi';

interface Opt { id: string; name: string; nameEn?: string | null; nameFr?: string | null; priceAdjustment: string }
interface Group { id: string; name: string; nameEn?: string | null; nameFr?: string | null; minSelections: number; maxSelections: number; options: Opt[] }
interface Variant { id: string; name: string; nameEn?: string | null; nameFr?: string | null; price: string }
interface Prod { id: string; name: string; nameEn?: string | null; nameFr?: string | null; basePrice: string; isAvailable?: boolean; variants: Variant[]; modifierGroups: Group[] }
interface Cat { id: string; products: Prod[] }
interface Zone { id: string; name: string; fee: string }

export interface EditableOrder {
  id: string; orderNumber: number; status: string; type: 'DELIVERY' | 'PICKUP';
  customerName: string; customerPhone: string | null; customerAddress: string | null; customerNotes: string | null;
  subtotal: string; deliveryFee: string; deliveryZone: string | null; total: string; currency: string;
  courierUserId?: string | null; courierName: string | null;
  paymentMethod?: 'CASH' | 'ONLINE'; paymentStatus?: string; collectedMethod?: string | null;
  items: { id: string; productName: string; variantName: string | null; unitPrice: string; quantity: number; lineTotal: string }[];
}
interface Courier { userId: string; name: string }
interface Line { key: string; orderItemId?: string; product?: Prod; variantId?: string; optionIds: string[]; label: string; unit: number; quantity: number }

const T = { accent: 'var(--accent)', line: '#00000018' };
const pick = (o: { name: string; nameEn?: string | null; nameFr?: string | null }, locale: string) =>
  (locale === 'en' && o.nameEn) || (locale === 'fr' && o.nameFr) || o.name;

/**
 * Edit an open order in place. A cashier types the restaurant's edit password
 * (a wrong one is shown under the field, the field clears and the sheet stays open);
 * a manager or the owner is not asked. The API recomputes the totals.
 */
export default function EditOrderSheet({ restaurantId, order, role, couriers, token, onClose, onSaved }: {
  restaurantId: string; order: EditableOrder; role: string | null; couriers: Courier[]; token: () => string;
  onClose: () => void; onSaved: (o: EditableOrder) => void;
}) {
  const { t, locale } = useI18n();
  const isCashier = role === 'CASHIER';
  const needsPw = role === 'CASHIER' || role === 'MANAGER';
  const moneyLocked = order.paymentStatus === 'PAID' || !!order.collectedMethod;
  const onTheWay = order.status === 'OUT_FOR_DELIVERY';
  const courierLocked = isCashier && onTheWay;

  const [name, setName] = useState(order.customerName);
  const [phone, setPhone] = useState(order.customerPhone ?? '');
  const [address, setAddress] = useState(order.customerAddress ?? '');
  const [notes, setNotes] = useState(order.customerNotes ?? '');
  const [type, setType] = useState(order.type);
  // How the money came in, not how the customer pays: a correction the cashier
  // can make while the shift is open. An online order has no collection to fix.
  const [collect, setCollect] = useState<'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET'>(
    (order.collectedMethod as 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | null) ?? 'CASH',
  );
  const [courierId, setCourierId] = useState(order.courierUserId ?? '');
  const [lines, setLines] = useState<Line[]>(() => order.items.map((i) => ({
    key: i.id, orderItemId: i.id, optionIds: [], quantity: i.quantity, unit: Number(i.unitPrice),
    label: `${i.productName}${i.variantName ? ` · ${i.variantName}` : ''}`,
  })));
  const [cats, setCats] = useState<Cat[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [zoneId, setZoneId] = useState('');
  const [adding, setAdding] = useState('');
  const [addVariant, setAddVariant] = useState('');
  const [addOpts, setAddOpts] = useState<string[]>([]);
  const [pw, setPw] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [noPwErr, setNoPwErr] = useState(false);
  const pwSet = useEditPasswordSet(restaurantId, role, token);
  const noPw = needsPw && (noPwErr || pwSet === false);
  const pwRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const mine = await apiFetch<{ restaurant: { id: string; slug: string } }[]>('/restaurants', { token: token() });
        const slug = mine.find((m) => m.restaurant.id === restaurantId)?.restaurant.slug;
        if (!slug) return;
        const res = await fetch(`${API_URL}/public/menus/${slug}`, { cache: 'no-store' });
        if (!res.ok) return;
        const j = await res.json();
        setCats(j.menu.categories as Cat[]);
        const zs = (j.restaurant?.deliveryZones ?? []) as Zone[];
        setZones(zs);
        setZoneId(zs.find((z) => z.name === order.deliveryZone)?.id ?? '');
      } catch { /* adding items is unavailable; the rest still edits */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  const products = useMemo(() => cats.flatMap((c) => c.products).filter((p) => p.isAvailable !== false), [cats]);
  const adder = products.find((p) => p.id === adding);

  const addLine = () => {
    if (!adder) return;
    if (adder.variants.length > 0 && !addVariant) { setErr(t('orders.editChoose')); return; }
    let unit = Number(addVariant ? adder.variants.find((v) => v.id === addVariant)?.price : adder.basePrice);
    for (const g of adder.modifierGroups) for (const o of g.options) if (addOpts.includes(o.id)) unit += Number(o.priceAdjustment);
    const v = adder.variants.find((x) => x.id === addVariant);
    setLines((ls) => [...ls, { key: `n-${Date.now()}-${ls.length}`, product: adder, variantId: addVariant || undefined, optionIds: addOpts, quantity: 1, unit,
      label: `${pick(adder, locale)}${v ? ` · ${pick(v, locale)}` : ''}` }]);
    setAdding(''); setAddVariant(''); setAddOpts([]); setErr('');
  };

  const fee = type === 'PICKUP' ? 0
    : zoneId && zones.find((z) => z.id === zoneId) && (type !== order.type || zones.find((z) => z.id === zoneId)!.name !== order.deliveryZone)
      ? Number(zones.find((z) => z.id === zoneId)!.fee) : Number(order.deliveryFee);
  const itemsTotal = lines.reduce((a, l) => a + l.unit * l.quantity, 0);
  const total = itemsTotal + fee;

  const save = async () => {
    setErr('');
    if (lines.length === 0) { setErr(t('orders.editNothing')); return; }
    const body: Record<string, unknown> = {};
    if (name.trim() !== order.customerName) body.customerName = name.trim();
    if (phone.trim() && phone.trim() !== (order.customerPhone ?? '')) body.customerPhone = phone.trim();
    if (address.trim() !== (order.customerAddress ?? '')) body.customerAddress = address.trim();
    if (notes.trim() !== (order.customerNotes ?? '')) body.customerNotes = notes.trim();
    if (!moneyLocked) {
      if (type !== order.type) body.type = type;
      if (type === 'DELIVERY' && zones.length > 0 && (type !== order.type || zones.find((z) => z.id === zoneId)?.name !== order.deliveryZone)) body.deliveryZoneId = zoneId || undefined;
      const same = lines.length === order.items.length && lines.every((l) => l.orderItemId && order.items.find((i) => i.id === l.orderItemId)?.quantity === l.quantity);
      if (!same) body.items = lines.map((l) => (l.orderItemId
        ? { orderItemId: l.orderItemId, quantity: l.quantity }
        : { productId: l.product!.id, ...(l.variantId ? { variantId: l.variantId } : {}), ...(l.optionIds.length ? { modifierOptionIds: l.optionIds } : {}), quantity: l.quantity }));
    }
    // The collection method is corrected even when the money is locked: the open
    // shift is what decides, and the server refuses a closed one.
    if (order.paymentMethod !== 'ONLINE' && collect !== ((order.collectedMethod as string | null) ?? 'CASH')) body.collectedMethod = collect;
    if (!courierLocked && type === 'DELIVERY' && courierId !== (order.courierUserId ?? '')) body.courierUserId = courierId || null;
    if (Object.keys(body).length === 0) { setErr(t('orders.editNothing')); return; }
    if (needsPw) body.editPassword = pw;
    setBusy(true);
    try {
      const saved = await apiFetch<EditableOrder>(`/restaurants/${restaurantId}/orders/${order.id}`, { method: 'PATCH', token: token(), body: JSON.stringify(body) });
      onSaved(saved ?? order);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'EDIT_PASSWORD_INVALID') {
        setPwErr(t('orders.cancelPwWrong'));
        setPw('');
        setTimeout(() => pwRef.current?.focus(), 0);
      } else if (code === 'EDIT_PASSWORD_NOT_SET') setNoPwErr(true);
      else setErr(t(`errors.${code ?? 'GENERIC'}`));
    } finally { setBusy(false); }
  };

  const lab = { display: 'block', fontSize: '0.8rem', fontWeight: 700, margin: '0.7rem 0 0.2rem' } as const;
  const stepBtn = { width: 34, height: 34, borderRadius: 999, border: `1.5px solid ${T.line}`, background: 'var(--white)', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer', color: 'inherit' } as const;
  const canPay = (m: string) => !(m === 'ONLINE' && order.paymentMethod !== 'ONLINE');

  return (
    <div role="dialog" aria-modal="true" aria-label={t('orders.editTitle')}
      style={{ position: 'fixed', inset: 0, background: '#0008', zIndex: 80, display: 'grid', placeItems: 'center', padding: '0.8rem', overflowY: 'auto' }}>
      <div className="card" style={{ padding: '1.1rem', maxWidth: 520, width: '100%', maxHeight: '94vh', overflowY: 'auto' }} data-testid="edit-order">
        <strong style={{ fontSize: '1.05rem' }}>{t('orders.editTitle')}</strong>
        <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>#{order.orderNumber}</div>
        <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('orders.editLead')}</p>
        {moneyLocked && <p className="small" style={{ margin: '0.5rem 0 0', background: '#b4530914', borderRadius: 8, padding: '0.4rem 0.6rem' }}>{t('orders.editLockedMoney')}</p>}
        {onTheWay && <p className="small" style={{ margin: '0.5rem 0 0', background: '#7c3aed14', borderRadius: 8, padding: '0.4rem 0.6rem' }}>{t('orders.editLockedWay')}</p>}

        <label style={lab} htmlFor="eo-name">{t('orders.editName')}</label>
        <input id="eo-name" className="input" style={{ width: '100%' }} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <label style={lab} htmlFor="eo-phone">{t('orders.editPhone')}</label>
        <input id="eo-phone" className="input" style={{ width: '100%' }} dir="ltr" value={phone} maxLength={24}
          placeholder={order.customerPhone ? '' : t('orders.editPhoneKeep')} onChange={(e) => setPhone(e.target.value)} />
        <label style={lab} htmlFor="eo-addr">{t('orders.editAddress')}</label>
        <input id="eo-addr" className="input" style={{ width: '100%' }} value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
        <label style={lab} htmlFor="eo-notes">{t('orders.editNotes')}</label>
        <input id="eo-notes" className="input" style={{ width: '100%' }} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />

        <span style={lab}>{t('orders.editType')}</span>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }} role="radiogroup" aria-label={t('orders.editType')}>
          {(['DELIVERY', 'PICKUP'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={type === v} disabled={moneyLocked || (onTheWay && v === 'PICKUP')}
              onClick={() => setType(v)} style={{
                padding: '0.4rem 0.9rem', borderRadius: 999, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', color: 'inherit',
                border: `1.5px solid ${type === v ? T.accent : T.line}`, background: type === v ? 'var(--accent-14)' : 'transparent', opacity: moneyLocked || (onTheWay && v === 'PICKUP') ? 0.5 : 1,
              }}>{t(v === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup')}</button>
          ))}
        </div>
        {type === 'DELIVERY' && zones.length > 0 && (
          <>
            <label style={lab} htmlFor="eo-zone">{t('orders.editZone')}</label>
            <select id="eo-zone" className="input" style={{ width: '100%' }} value={zoneId} disabled={moneyLocked || onTheWay} onChange={(e) => setZoneId(e.target.value)}>
              <option value="">{t('orders.editChoose')}</option>
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name} · {formatPrice(z.fee, order.currency, locale)}</option>)}
            </select>
          </>
        )}

        <span style={lab}>{t('orders.editPay')}</span>
        {order.paymentMethod === 'ONLINE' ? (
          <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('orders.payOnline')}</div>
        ) : (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }} role="radiogroup" aria-label={t('orders.editPay')}>
            {(['CASH', 'CARD', 'INSTAPAY', 'EWALLET'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={collect === m} onClick={() => setCollect(m)} style={{
                padding: '0.4rem 0.9rem', borderRadius: 999, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', color: 'inherit',
                border: `1.5px solid ${collect === m ? T.accent : T.line}`, background: collect === m ? 'var(--accent-14)' : 'transparent',
              }}>{t(`method.${m}`)}</button>
            ))}
          </div>
        )}

        {type === 'DELIVERY' && (
          <>
            <label style={lab} htmlFor="eo-courier">{t('orders.editCourier')}</label>
            <select id="eo-courier" className="input" style={{ width: '100%' }} value={courierId} disabled={courierLocked} onChange={(e) => setCourierId(e.target.value)}>
              <option value="">{t('orders.editNoCourier')}</option>
              {couriers.map((c) => <option key={c.userId} value={c.userId}>{c.name}</option>)}
            </select>
          </>
        )}

        <span style={lab}>{t('orders.editItems')}</span>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.45rem' }}>
          {lines.map((l) => (
            <li key={l.key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'space-between' }}>
              <span style={{ flex: 1, fontSize: '0.9rem' }}>{l.label}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <button type="button" aria-label="+" disabled={moneyLocked || l.quantity >= 20} style={stepBtn} onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity + 1 } : x)))}>+</button>
                <strong style={{ minWidth: '1.6ch', textAlign: 'center' }}>{l.quantity}</strong>
                <button type="button" aria-label="−" disabled={moneyLocked || l.quantity <= 1} style={stepBtn} onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity - 1 } : x)))}>−</button>
              </span>
              <button type="button" className="btn btn-ghost" disabled={moneyLocked || lines.length <= 1} style={{ padding: '0.25rem 0.55rem', fontSize: '0.8rem', color: 'var(--red-600)' }}
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>{t('orders.editRemove')}</button>
            </li>
          ))}
        </ul>

        {!moneyLocked && products.length > 0 && (
          <div style={{ marginTop: '0.6rem', display: 'grid', gap: '0.4rem' }}>
            <select className="input" style={{ width: '100%' }} aria-label={t('orders.editAddItem')} value={adding} onChange={(e) => { setAdding(e.target.value); setAddVariant(''); setAddOpts([]); }}>
              <option value="">{t('orders.editAddItem')}</option>
              {products.map((p) => <option key={p.id} value={p.id}>{pick(p, locale)}</option>)}
            </select>
            {adder && adder.variants.length > 0 && (
              <select className="input" style={{ width: '100%' }} aria-label={t('orders.editChoose')} value={addVariant} onChange={(e) => setAddVariant(e.target.value)}>
                <option value="">{t('orders.editChoose')}</option>
                {adder.variants.map((v) => <option key={v.id} value={v.id}>{pick(v, locale)} · {formatPrice(v.price, order.currency, locale)}</option>)}
              </select>
            )}
            {adder && adder.modifierGroups.map((g) => (
              <div key={g.id} style={{ fontSize: '0.85rem' }}>
                <strong>{pick(g, locale)}</strong>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {g.options.map((o) => (
                    <label key={o.id} style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
                      <input type="checkbox" checked={addOpts.includes(o.id)} onChange={(e) => setAddOpts((cur) => (e.target.checked ? [...cur, o.id] : cur.filter((x) => x !== o.id)))} /> {pick(o, locale)}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            {adder && <button type="button" className="btn btn-ghost" onClick={addLine}>+ {t('orders.editAddGo')}</button>}
          </div>
        )}

        <p style={{ margin: '0.8rem 0 0', fontWeight: 800 }} data-testid="edit-total">{t('orders.editTotal')}: {formatPrice(String(total), order.currency, locale)}</p>

        {noPw && <NoEditPassword restaurantId={restaurantId} role={role} />}
        {needsPw && !noPw && (
          <>
            <label style={lab} htmlFor="eo-pw">{t('orders.editPw')}</label>
            <input id="eo-pw" className="input" style={{ width: '100%' }} dir="ltr" type="password" maxLength={64} ref={pwRef}
              aria-invalid={!!pwErr} value={pw} onChange={(e) => { setPw(e.target.value); if (pwErr) setPwErr(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && pw) void save(); }} />
            {pwErr && <p role="alert" data-testid="edit-password-error" style={{ color: 'var(--red-600)', fontWeight: 700, margin: '0.45rem 0 0' }}>{pwErr}</p>}
          </>
        )}
        {err && <p role="alert" style={{ color: 'var(--red-600)', fontWeight: 700, margin: '0.5rem 0 0' }}>{err}</p>}
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '0.9rem' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('orders.editCancel')}</button>
          <button type="button" className="btn btn-primary" disabled={busy || noPw || (needsPw && !pw)} onClick={() => void save()}>{t('orders.editSave')}</button>
        </div>
      </div>
    </div>
  );
}
