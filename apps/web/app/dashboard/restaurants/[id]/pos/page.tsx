'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { API_URL, apiFetch } from '../../../../../lib/api';
import { getDeviceId } from '../../../../../lib/device';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';

interface Opt { id: string; name: string; nameEn?: string | null; nameFr?: string | null; priceAdjustment: string }
interface Group { id: string; name: string; nameEn?: string | null; nameFr?: string | null; minSelections: number; maxSelections: number; options: Opt[] }
interface Variant { id: string; name: string; nameEn?: string | null; nameFr?: string | null; price: string }
interface Prod {
  id: string; name: string; nameEn?: string | null; nameFr?: string | null; basePrice: string; isAvailable?: boolean;
  images?: { url: string; altText?: string | null }[];
  variants: Variant[]; modifierGroups: Group[];
}
interface Cat { id: string; name: string; nameEn?: string | null; nameFr?: string | null; products: Prod[] }
interface Zone { id: string; name: string; fee: string }
interface Line { key: string; product: Prod; variantId?: string; optionIds: string[]; quantity: number }

const loc = (o: { name: string; nameEn?: string | null; nameFr?: string | null }, l: string) =>
  (l === 'en' ? o.nameEn : l === 'fr' ? o.nameFr : null) || o.name;

const T = { accent: 'var(--accent)', accentSoft: 'var(--accent-14)', ink: '#291f27', line: '#00000018', cream: '#fff4e6' };

/**
 * The counter (POS) screen: a visual menu of the published items, a cart on the
 * side, and one submit. Prices here are only a preview; the server prices the order.
 */
export default function PosPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const router = useRouter();
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();

  const [cats, setCats] = useState<Cat[] | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [currency, setCurrency] = useState('EGP');
  const [loadErr, setLoadErr] = useState('');
  const [cat, setCat] = useState<string>('');
  const [picking, setPicking] = useState<Prod | null>(null);
  const [variantId, setVariantId] = useState('');
  const [optionIds, setOptionIds] = useState<string[]>([]);
  const [pickQty, setPickQty] = useState(1);
  const [lines, setLines] = useState<Line[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [type, setType] = useState<'PICKUP' | 'DELIVERY'>('PICKUP');
  const [zoneId, setZoneId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<number | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const mine = await apiFetch<{ role: string; restaurant: { id: string; slug: string } }[]>('/restaurants', { token: token() });
        const slug = mine.find((m) => m.restaurant.id === restaurantId)?.restaurant.slug;
        if (!slug) throw new Error('slug');
        const res = await fetch(`${API_URL}/public/menus/${slug}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('menu');
        const j = await res.json();
        setCats(j.menu.categories as Cat[]);
        setZones((j.restaurant?.deliveryZones ?? []) as Zone[]);
        setCurrency(j.restaurant?.currency ?? 'EGP');
      } catch { setLoadErr(t('pos.menuError')); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  const unit = (l: Line) => {
    let u = Number(l.variantId ? l.product.variants.find((v) => v.id === l.variantId)?.price : l.product.basePrice);
    for (const g of l.product.modifierGroups) for (const o of g.options) if (l.optionIds.includes(o.id)) u += Number(o.priceAdjustment);
    return u;
  };
  const itemsTotal = useMemo(() => lines.reduce((s, l) => s + unit(l) * l.quantity, 0), [lines]);
  const fee = type === 'DELIVERY' ? Number(zones.find((z) => z.id === zoneId)?.fee ?? 0) : 0;
  const money = (v: number | string) => formatPrice(String(v), currency, locale);

  const addLine = (p: Prod, vId?: string, opts: string[] = [], qty = 1) => {
    setLines((ls) => [...ls, { key: `${Date.now()}-${ls.length}`, product: p, variantId: vId, optionIds: opts, quantity: qty }]);
  };

  const tapProduct = (p: Prod) => {
    const needsChoice = p.variants.length > 0 || p.modifierGroups.length > 0;
    if (!needsChoice) { addLine(p); return; }
    setPicking(p);
    setVariantId('');
    setOptionIds([]);
    setPickQty(1);
  };

  const confirmPick = () => {
    if (!picking) return;
    if (picking.variants.length > 0 && !variantId) { setErr(t('pos.chooseVariant')); return; }
    setErr('');
    addLine(picking, variantId || undefined, optionIds, pickQty);
    setPicking(null);
  };

  const reset = () => {
    setLines([]); setName(''); setPhone(''); setAddress(''); setNotes('');
    setType('PICKUP'); setZoneId(''); setErr('');
  };

  const submit = async () => {
    setErr('');
    if (name.trim().length < 2) { setErr(t('counter.nameRequired')); return; }
    const digits = phone.replace(/[^0-9]/g, '');
    if (digits.length < 8 || digits.length > 15) { setErr(t('counter.phoneRequired')); return; }
    if (lines.length === 0) { setErr(t('counter.noItems')); return; }
    if (type === 'DELIVERY' && zones.length > 0 && !zoneId) { setErr(t('counter.zoneRequired')); return; }
    setBusy(true);
    try {
      const created = await apiFetch<{ orderNumber: number }>(`/restaurants/${restaurantId}/orders`, {
        method: 'POST', token: token(),
        body: JSON.stringify({
          deviceId: getDeviceId(),
          type, customerName: name.trim(), customerPhone: phone.trim(),
          ...(address.trim() ? { customerAddress: address.trim() } : {}),
          ...(notes.trim() ? { customerNotes: notes.trim() } : {}),
          ...(type === 'DELIVERY' && zoneId ? { deliveryZoneId: zoneId } : {}),
          items: lines.map((l) => ({
            productId: l.product.id, quantity: l.quantity,
            ...(l.variantId ? { variantId: l.variantId } : {}),
            ...(l.optionIds.length ? { modifierOptionIds: l.optionIds } : {}),
          })),
        }),
      });
      reset();
      setCartOpen(false);
      setDone(created.orderNumber);
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    } finally { setBusy(false); }
  };

  const shown = useMemo(() => {
    const all = (cats ?? []).flatMap((c) => c.products.filter((p) => p.isAvailable !== false).map((p) => ({ p, c })));
    return cat ? all.filter((x) => x.c.id === cat) : all;
  }, [cats, cat]);

  const card: React.CSSProperties = {
    border: `1px solid ${T.line}`, borderRadius: 16, background: 'var(--white)', overflow: 'hidden',
    cursor: 'pointer', textAlign: 'start', padding: 0, display: 'flex', flexDirection: 'column',
  };
  const thumb = (p: Prod) => {
    const raw = p.images?.[0]?.url;
    // Dev uploads come back relative to the API host.
    const url = raw ? (raw.startsWith('/') ? `${new URL(API_URL).origin}${raw}` : raw) : null;
    if (url) {
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={url} alt={p.images?.[0]?.altText ?? p.name} style={{ width: '100%', height: 110, objectFit: 'cover', display: 'block' }} />;
    }
    return (
      <div aria-hidden style={{
        width: '100%', height: 110, display: 'grid', placeItems: 'center',
        background: `linear-gradient(135deg, ${T.cream}, #f6e3cf)`, color: T.accent, fontSize: '1.9rem', fontWeight: 800,
      }}>
        {p.name.trim().charAt(0)}
      </div>
    );
  };

  const cartBody = (
    <>
      <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>{t('pos.cart')} <span className="muted small">({lines.length})</span></h2>
      {lines.length === 0 ? (
        <p className="muted small" style={{ margin: '0.5rem 0 0' }}>{t('pos.cartEmpty')}</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: '0.6rem 0 0', padding: 0, display: 'grid', gap: '0.45rem' }}>
          {lines.map((l) => (
            <li key={l.key} style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: '0.45rem 0.6rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 700 }}>
                <span>{loc(l.product, locale)}{l.variantId ? ` · ${loc(l.product.variants.find((v) => v.id === l.variantId)!, locale)}` : ''}</span>
                <span style={{ whiteSpace: 'nowrap' }}>{money(unit(l) * l.quantity)}</span>
              </div>
              {l.optionIds.length > 0 && (
                <div className="muted small" style={{ fontSize: '0.76rem' }}>
                  {l.product.modifierGroups.flatMap((g) => g.options.filter((o) => l.optionIds.includes(o.id)).map((o) => loc(o, locale))).join(' · ')}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.35rem' }}>
                <button type="button" aria-label="-" onClick={() => setLines((ls) => ls.map((x) => x.key === l.key ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))}
                  style={{ width: 34, height: 34, borderRadius: 9, border: `1px solid ${T.line}`, background: 'var(--white)', fontSize: '1.05rem', cursor: 'pointer' }}>−</button>
                <strong style={{ minWidth: 22, textAlign: 'center' }}>{l.quantity}</strong>
                <button type="button" aria-label="+" onClick={() => setLines((ls) => ls.map((x) => x.key === l.key ? { ...x, quantity: Math.min(50, x.quantity + 1) } : x))}
                  style={{ width: 34, height: 34, borderRadius: 9, border: `1px solid ${T.line}`, background: 'var(--white)', fontSize: '1.05rem', cursor: 'pointer' }}>+</button>
                <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  style={{ marginInlineStart: 'auto', border: 0, background: 'transparent', color: 'var(--red-600)', fontWeight: 800, cursor: 'pointer', fontSize: '0.82rem' }}>✕</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div style={{ display: 'grid', gap: '0.45rem', marginTop: '0.7rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
          <label className="small">{t('counter.name')} *
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%', padding: '0.5rem 0.6rem' }} />
          </label>
          <label className="small">{t('counter.phone')} *
            <input className="input" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={{ width: '100%', padding: '0.5rem 0.6rem' }} />
          </label>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem' }}>
          {(['PICKUP', 'DELIVERY'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setType(k)} style={{
              flex: 1, padding: '0.5rem 0.8rem', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
              border: `1.5px solid ${type === k ? T.accent : T.line}`, background: type === k ? T.accentSoft : 'var(--white)', color: 'inherit',
            }}>{t(k === 'PICKUP' ? 'orders.pickup' : 'orders.delivery')}</button>
          ))}
        </div>
        {type === 'DELIVERY' && (
          <div style={{ display: 'grid', gap: '0.45rem' }}>
            <label className="small">{t('counter.address')} ({t('counter.optional')})
              <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} style={{ width: '100%', padding: '0.5rem 0.6rem' }} />
            </label>
            {zones.length > 0 && (
              <label className="small">{t('counter.zone')} *
                <select className="input" value={zoneId} onChange={(e) => setZoneId(e.target.value)} style={{ width: '100%', padding: '0.5rem 0.6rem' }}>
                  <option value="">-</option>
                  {zones.map((z) => <option key={z.id} value={z.id}>{z.name} · {money(z.fee)}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        <label className="small">{t('orders.notes')}
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ width: '100%', padding: '0.5rem 0.6rem' }} />
        </label>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.7rem', fontWeight: 800 }}>
        <span>{t('orders.total')}{fee > 0 ? ` (+${money(fee)})` : ''}</span>
        <span style={{ fontSize: '1.2rem' }}>{money(itemsTotal + fee)}</span>
      </div>
      {err && <p role="alert" style={{ color: 'var(--red-600)', margin: '0.4rem 0 0' }}>{err}</p>}
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit()}
        style={{ width: '100%', padding: '0.7rem', marginTop: '0.6rem', fontSize: '1rem' }}>
        {busy ? t('common.busy') : t('counter.submit')}
      </button>
      <p className="muted small" style={{ margin: '0.4rem 0 0', fontSize: '0.75rem' }}>{t('counter.priceNote')}</p>
    </>
  );

  return (
    <main style={{ padding: '1rem 1rem 6rem', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0 }}>{t('pos.title')}</h1>
          <p className="muted small" style={{ margin: '0.15rem 0 0' }}>{t('counter.hint')}</p>
        </div>
        {done !== null && (
          <div role="status" style={{ background: 'var(--green-600)', color: 'var(--white)', borderRadius: 12, padding: '0.45rem 0.9rem', fontWeight: 700 }}>
            {t('pos.created')} #{done}
            <button type="button" onClick={() => router.push(`/dashboard/restaurants/${restaurantId}/orders`)}
              style={{ marginInlineStart: '0.6rem', background: 'transparent', border: '1px solid #ffffff88', color: 'var(--white)', borderRadius: 8, padding: '0.2rem 0.5rem', cursor: 'pointer', fontSize: '0.8rem' }}>
              {t('pos.viewOrders')}
            </button>
          </div>
        )}
      </div>

      <div className="pos-grid" style={{ display: 'grid', gap: '1rem', marginTop: '0.9rem' }}>
        <div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.7rem' }}>
            <button type="button" onClick={() => setCat('')} style={{
              padding: '0.5rem 1rem', borderRadius: 999, fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
              border: `1.5px solid ${cat === '' ? T.accent : T.line}`, background: cat === '' ? T.accent : 'var(--white)', color: cat === '' ? 'var(--white)' : 'inherit',
            }}>{t('pos.all')}</button>
            {(cats ?? []).map((c) => (
              <button key={c.id} type="button" onClick={() => setCat(c.id)} style={{
                padding: '0.5rem 1rem', borderRadius: 999, fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
                border: `1.5px solid ${cat === c.id ? T.accent : T.line}`, background: cat === c.id ? T.accent : 'var(--white)', color: cat === c.id ? 'var(--white)' : 'inherit',
              }}>{loc(c, locale)}</button>
            ))}
          </div>

          {loadErr && <p role="alert" style={{ color: 'var(--red-600)' }}>{loadErr}</p>}
          {!cats && !loadErr && <p className="muted small">{t('common.loading')}</p>}
          {cats && shown.length === 0 && <p className="muted small">{t('pos.empty')}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.7rem' }}>
            {shown.map(({ p }) => (
              <button key={p.id} type="button" className="till-btn till-btn-calm" onClick={() => tapProduct(p)} style={card} aria-label={`${p.name} ${money(p.basePrice)}`}>
                {thumb(p)}
                <div style={{ padding: '0.5rem 0.6rem 0.65rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', lineHeight: 1.3 }}>{loc(p, locale)}</div>
                  <div style={{ color: T.accent, fontWeight: 800, fontSize: '0.9rem', marginTop: '0.15rem' }}>{money(p.basePrice)}</div>
                  {(p.variants.length > 0 || p.modifierGroups.length > 0) && (
                    <div className="muted small" style={{ fontSize: '0.72rem' }}>{t('pos.hasChoices')}</div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Desktop and tablet: the cart sits beside the menu. Phone: a sheet. */}
        <aside className="pos-cart" style={{ border: `1px solid ${T.line}`, borderRadius: 16, background: 'var(--white)', padding: '0.8rem', alignSelf: 'start', position: 'sticky', top: '0.8rem' }}>
          {cartBody}
        </aside>
      </div>

      {/* Phone: total bar opens the cart */}
      <div className="pos-bar" style={{ position: 'fixed', insetInline: 0, bottom: 0, background: 'var(--white)', borderTop: `1px solid ${T.line}`, padding: '0.6rem 0.8rem', display: 'none', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', zIndex: 40 }}>
        <div>
          <div className="muted small" style={{ fontSize: '0.75rem' }}>{lines.length} {t('pos.items')}</div>
          <strong style={{ fontSize: '1.05rem' }}>{money(itemsTotal + fee)}</strong>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCartOpen(true)} style={{ padding: '0.6rem 1.2rem' }}>{t('pos.cart')} ({lines.length})</button>
      </div>
      {cartOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(30,20,10,0.4)', zIndex: 50, display: 'flex', alignItems: 'flex-end' }} onClick={() => setCartOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--white)', width: '100%', maxHeight: '88vh', overflowY: 'auto', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <strong>{t('pos.cart')}</strong>
              <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.7rem' }} onClick={() => setCartOpen(false)}>{t('common.close')}</button>
            </div>
            {cartBody}
          </div>
        </div>
      )}

      {/* Choosing a variant or a modifier for one item */}
      {picking && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(30,20,10,0.45)', zIndex: 60, display: 'grid', placeItems: 'center', padding: '1rem' }} onClick={() => setPicking(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--white)', borderRadius: 18, padding: '1rem', width: 'min(460px, 96vw)', maxHeight: '86vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '1.05rem' }}>{loc(picking, locale)}</strong>
              <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.7rem' }} onClick={() => setPicking(null)}>{t('common.close')}</button>
            </div>
            {picking.variants.length > 0 && (
              <div style={{ marginTop: '0.6rem' }}>
                <div className="small" style={{ fontWeight: 700, marginBottom: '0.25rem' }}>{t('counter.chooseVariant')}</div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {picking.variants.map((v) => (
                    <button key={v.id} type="button" onClick={() => setVariantId(v.id)} style={{
                      padding: '0.5rem 0.9rem', borderRadius: 10, cursor: 'pointer', fontWeight: 700,
                      border: `1.5px solid ${variantId === v.id ? T.accent : T.line}`, background: variantId === v.id ? T.accentSoft : 'var(--white)', color: 'inherit',
                    }}>{loc(v, locale)} · {money(v.price)}</button>
                  ))}
                </div>
              </div>
            )}
            {picking.modifierGroups.map((g) => (
              <fieldset key={g.id} style={{ border: 0, padding: 0, margin: '0.6rem 0 0' }}>
                <legend className="small" style={{ fontWeight: 700 }}>{loc(g, locale)}</legend>
                <div style={{ display: 'grid', gap: '0.3rem' }}>
                  {g.options.map((o) => (
                    <label key={o.id} className="small" style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', padding: '0.35rem 0.5rem', border: `1px solid ${T.line}`, borderRadius: 10 }}>
                      <input type="checkbox" checked={optionIds.includes(o.id)}
                        onChange={(e) => setOptionIds((cur) => e.target.checked ? [...cur, o.id] : cur.filter((x) => x !== o.id))} />
                      <span style={{ flex: 1 }}>{loc(o, locale)}</span>
                      {Number(o.priceAdjustment) !== 0 && <span className="muted small">+{money(o.priceAdjustment)}</span>}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.8rem' }}>
              <button type="button" onClick={() => setPickQty((q) => Math.max(1, q - 1))} style={{ width: 40, height: 40, borderRadius: 10, border: `1px solid ${T.line}`, background: 'var(--white)', fontSize: '1.15rem', cursor: 'pointer' }}>−</button>
              <strong style={{ minWidth: 26, textAlign: 'center', fontSize: '1.05rem' }}>{pickQty}</strong>
              <button type="button" onClick={() => setPickQty((q) => Math.min(50, q + 1))} style={{ width: 40, height: 40, borderRadius: 10, border: `1px solid ${T.line}`, background: 'var(--white)', fontSize: '1.15rem', cursor: 'pointer' }}>+</button>
              <button type="button" className="btn btn-primary" onClick={confirmPick} style={{ marginInlineStart: 'auto', padding: '0.6rem 1.3rem' }}>{t('pos.add')}</button>
            </div>
            {err && <p role="alert" style={{ color: 'var(--red-600)', margin: '0.5rem 0 0' }}>{err}</p>}
          </div>
        </div>
      )}
    </main>
  );
}
