'use client';
import { useEffect, useMemo, useState } from 'react';
import { API_URL, mediaUrl } from '../../lib/api';
import { formatPrice, formatPriceParts } from '../../lib/format';
import { translate } from '../../lib/i18n';
import type { PublicMenuData } from './MenuRenderer';

type Product = PublicMenuData['menu']['categories'][number]['products'][number];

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

export interface DeliveryZoneInfo {
  id: string; name: string; fee: string; minOrder: string; etaMinutes: number | null;
}

interface Props {
  slug: string;
  lang: string;
  currency: string;
  isRtl: boolean;
  colors: { bg: string; fg: string; card: string; accent: string };
  delivery?: { prepMinutes?: number | null; zones?: DeliveryZoneInfo[] };
  /** Server tells us Paymob is configured; only then offer online payment. */
  onlinePayment?: boolean;
}

export interface OrderingCtx {
  openFor: (p: Product) => void;
  colors: Props['colors'];
}

const CART_KEY = (slug: string) => `menusaas-cart:${slug}`;
const LAST_ORDER_KEY = (slug: string) => `menusaas-last-order:${slug}`;

function t(lang: string, key: string): string {
  return translate(lang === 'fr' ? 'fr' : lang === 'en' ? 'en' : 'ar', key);
}

/** Small "+" affordance rendered inside each template's item layout. */
export function AddButton({ p, ctx, onAdd }: { p: Product; ctx: { colors: Props['colors'] }; onAdd: (p: Product) => void }) {
  const needsConfig = p.variants.length > 0 || p.modifierGroups.length > 0;
  const [added, setAdded] = useState(false);
  return (
    <button
      type="button"
      aria-label={needsConfig ? 'customize and add' : 'add to cart'}
      className={`ob-btn${added ? ' ob-added' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        setAdded(true);
        flyToCart(e.currentTarget, ctx.colors.accent);
        onAdd(p);
        setTimeout(() => setAdded(false), 700);
      }}
      style={{
        background: ctx.colors.accent, color: ctx.colors.bg, border: 'none', borderRadius: 999,
        minWidth: 34, height: 34, fontSize: '1.15rem', fontWeight: 800, cursor: 'pointer',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 0.6rem',
        flexShrink: 0,
      }}
    >
      <span className="ob-content">{needsConfig ? '＋・' : '＋'}</span>
      <span className="ob-check" aria-hidden>✓</span>
    </button>
  );
}

function linePrice(l: CartLine) { return l.unitPrice * l.quantity; }

/** Fly-to-cart: a glowing dot arcs from the tapped button to the cart bar
 *  (the add-card reference the user sent). Pure transform transitions on two
 *  nested elements (X outer, Y inner) so the path arcs; skipped entirely
 *  under prefers-reduced-motion. */
function flyToCart(fromEl: HTMLElement | null, accent: string) {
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
function PriceChip({ value, currency, lang }: { value: number | string; currency: string; lang: string }) {
  const { num, sym } = formatPriceParts(value, currency, lang);
  return (
    <span className="ob-price-chip">
      <strong>{num}</strong>
      {' '}
      <small>{sym}</small>
    </span>
  );
}

export function OrderingLayer({ slug, lang, currency, isRtl, colors, delivery, onlinePayment, children }: Props & { children: (openFor: (p: Product) => void, cartCtl: { count: number; openCart: () => void }) => React.ReactNode }) {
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
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (count === 0) return;
    setPop(true);
    const id = setTimeout(() => setPop(false), 380);
    return () => clearTimeout(id);
  }, [count]);

  return (
    <>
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
          onClose={() => setDrawerOpen(false)}
        />
      )}
      <LastOrderChip slug={slug} lang={lang} colors={colors} />
    </>
  );
}

/* ---------------- Item options modal ---------------- */

function OptionsModal({ p, lang, currency, colors, onClose, onAdd }: {
  p: Product; lang: string; currency: string;
  colors: Props['colors']; onClose: () => void; onAdd: (line: CartLine) => void;
}) {
  const [variantId, setVariantId] = useState<string | undefined>(p.variants[0]?.id);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  // Retriggers the glow/price reaction whenever the selection changes
  const [selKey, setSelKey] = useState(0);

  const name = (o: { name: string; nameEn?: string | null; nameFr?: string | null }) =>
    lang === 'fr' ? o.nameFr ?? o.nameEn ?? o.name : lang === 'ar' ? o.name : o.nameEn ?? o.name;

  const unit = useMemo(() => {
    let u = p.variants.length ? Number(p.variants.find((v) => v.id === variantId)?.price ?? 0) : Number(p.basePrice);
    for (const g of p.modifierGroups) {
      for (const o of g.options) {
        if ((selected[g.id] ?? []).includes(o.id)) u += Number(o.priceAdjustment);
      }
    }
    return u;
  }, [p, variantId, selected]);

  const toggle = (groupId: string, optionId: string, max: number) => {
    setSelected((prev) => {
      const cur = prev[groupId] ?? [];
      const next = cur.includes(optionId)
        ? cur.filter((id) => id !== optionId)
        : max === 1 ? [optionId] : cur.length < max ? [...cur, optionId] : cur;
      return { ...prev, [groupId]: next };
    });
  };

  const [confirmed, setConfirmed] = useState(false);
  const confirm = () => {
    if (confirmed) return;
    for (const g of p.modifierGroups) {
      const n = (selected[g.id] ?? []).length;
      if (n < g.minSelections) { setError(`${name(g)}: ${t(lang, 'order.required')}`); return; }
    }
    const mods = p.modifierGroups.flatMap((g) =>
      g.options.filter((o) => (selected[g.id] ?? []).includes(o.id))
        .map((o) => ({ id: o.id, label: `${name(g)}: ${name(o)}` })));
    const line = {
      key: `${p.id}|${variantId ?? ''}|${mods.map((m) => m.id).sort().join(',')}`,
      productId: p.id, name: name(p),
      variantId, variantName: p.variants.find((v) => v.id === variantId)?.name,
      modifierOptionIds: mods.map((m) => m.id), modifiersSummary: mods.map((m) => m.label),
      unitPrice: unit, quantity: qty,
    };
    setConfirmed(true);
    // let the morph play before the modal closes
    setTimeout(() => onAdd(line), 420);
  };

  const totalPrice = unit * qty;
  useEffect(() => { setSelKey((k) => k + 1); }, [totalPrice]);
  const heroImg = mediaUrl(p.images[0]?.url);
  // Deterministic per-variant tint: the reference recording's glow re-tints
  // with the selection (green for lime, red for cola). Modifier-only
  // products keep the template accent.
  const variantHue = useMemo(() => {
    const s = variantId ?? '';
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }, [variantId]);
  const glowColor = p.variants.length ? `hsl(${variantHue} 82% 55% / 0.5)` : `${colors.accent}70`;

  return (
    <div role="dialog" aria-modal="true" onClick={onClose} className="ob-backdrop" style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 60,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
    }}>
      <div onClick={(e) => e.stopPropagation()} className="ob-sheet" style={{
        background: colors.card, color: colors.fg, width: '100%', maxWidth: 480,
        borderRadius: '18px 18px 0 0', padding: '1.2rem', maxHeight: '85vh', overflowY: 'auto',
      }}>
        <div className="ob-rise" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 800 }}>{name(p)}</h3>
          <button type="button" onClick={onClose} aria-label="close" style={{ background: 'none', border: 'none', fontSize: '1.3rem', cursor: 'pointer', color: colors.fg }}>✕</button>
        </div>

        {heroImg && (
          <div className="ob-hero">
            <div key={selKey} className="ob-glow" aria-hidden
              style={{ background: `radial-gradient(circle, ${glowColor} 0%, transparent 70%)` }} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={heroImg} alt={p.images[0].altText ?? name(p)} />
          </div>
        )}

        {p.variants.length > 0 && (
          <div className="ob-rise" style={{ marginTop: '0.9rem', animationDelay: '60ms' }}>
            {p.variants.map((v) => (
              <label key={v.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.5rem 0', cursor: 'pointer', borderBottom: `1px solid ${colors.fg}12` }}>
                <span><input type="radio" name="variant" checked={variantId === v.id} onChange={() => setVariantId(v.id)} style={{ marginInlineEnd: '0.5rem' }} />{name(v)}</span>
                <strong style={{ color: colors.accent }}>{formatPrice(v.price, currency, lang)}</strong>
              </label>
            ))}
          </div>
        )}

        {p.modifierGroups.map((g, gi) => (
          <div key={g.id} className="ob-rise" style={{ marginTop: '0.9rem', animationDelay: `${110 + gi * 40}ms` }}>
            <p style={{ fontWeight: 700, fontSize: '0.92rem' }}>
              {name(g)}{' '}
              <span style={{ fontWeight: 400, fontSize: '0.8rem', opacity: 0.65 }}>
                {g.minSelections > 0 ? `(${t(lang, 'order.required')})` : `(${t(lang, 'order.optional')})`}
              </span>
            </p>
            {g.options.map((o) => {
              const checked = (selected[g.id] ?? []).includes(o.id);
              return (
                <label key={o.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.45rem 0', cursor: 'pointer', borderBottom: `1px solid ${colors.fg}12` }}>
                  <span>
                    <input type={g.maxSelections === 1 ? 'radio' : 'checkbox'} checked={checked}
                      onChange={() => toggle(g.id, o.id, g.maxSelections)} style={{ marginInlineEnd: '0.5rem' }} />
                    {name(o)}
                  </span>
                  {Number(o.priceAdjustment) > 0 && <span style={{ color: colors.accent }}>+{formatPrice(o.priceAdjustment, currency, lang)}</span>}
                </label>
              );
            })}
          </div>
        ))}

        {error && <p role="alert" style={{ color: '#c0392b', fontSize: '0.85rem', marginTop: '0.6rem' }}>{error}</p>}

        <div className="ob-rise" style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', marginTop: '1rem', animationDelay: `${150 + p.modifierGroups.length * 40}ms` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', border: `1.5px solid ${colors.fg}33`, borderRadius: 10, padding: '0.3rem 0.6rem' }}>
            <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} style={stepBtn}>−</button>
            <strong>{qty}</strong>
            <button type="button" onClick={() => setQty((q) => Math.min(20, q + 1))} style={stepBtn}>+</button>
          </div>
          <button type="button" onClick={(e) => { flyToCart(e.currentTarget, colors.accent); confirm(); }} className={`ob-btn${confirmed ? ' ob-added' : ''}`} style={{
            flex: 1, background: colors.accent, color: colors.bg, border: 'none', borderRadius: 10,
            padding: '0.7rem', fontWeight: 800, fontSize: '1rem', cursor: 'pointer',
          }}>
            <span className="ob-content">
              {t(lang, 'order.addToCart')}
              <span key={selKey} className="ob-price-pop">
                <PriceChip value={totalPrice} currency={currency} lang={lang} />
              </span>
            </span>
            <span className="ob-check" aria-hidden>✓</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const stepBtn: React.CSSProperties = { background: 'none', border: 'none', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer', padding: '0 0.4rem', color: 'inherit' };

/* ---------------- Cart drawer + checkout ---------------- */

function CartDrawer({ slug, cart, setCart, lang, currency, isRtl, colors, delivery, onlinePayment, onClose }: {
  slug: string; cart: CartLine[]; setCart: (c: CartLine[]) => void;
  lang: string; currency: string; isRtl: boolean; colors: Props['colors'];
  delivery?: Props['delivery']; onlinePayment?: boolean; onClose: () => void;
}) {
  const zones = delivery?.zones ?? [];
  const [zoneId, setZoneId] = useState('');
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [form, setForm] = useState({ name: '', phone: '', type: 'DELIVERY' as 'DELIVERY' | 'PICKUP', address: '', notes: '', paymentMethod: 'CASH' as 'CASH' | 'ONLINE' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [placed, setPlaced] = useState<{ orderNumber: number; total: string; paymentMethod?: string; paymentStatus?: string; paymentUrl?: string | null } | null>(null);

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
    if (form.name.trim().length < 2) e.name = t(lang, 'order.errName');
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
        else if (code === 'DELIVERY_ZONE_REQUIRED' || code === 'DELIVERY_ZONE_INVALID') setSubmitError(t(lang, 'order.errZone'));
        else setSubmitError(t(lang, 'order.failed'));
        return;
      }
      const body = await res.json();
      setPlaced(body);
      try {
        localStorage.setItem(LAST_ORDER_KEY(slug), JSON.stringify({ orderNumber: body.orderNumber, phone: form.phone.trim() }));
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
      {errors[key] && <span role="alert" style={{ color: '#c0392b', fontSize: '0.78rem' }}>{errors[key]}</span>}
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
            {step === 'done' ? t(lang, 'order.placedTitle') : step === 'checkout' ? t(lang, 'order.checkout') : t(lang, 'order.cart')}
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
                    <button type="button" onClick={() => setQty(l.key, l.quantity - 1)} style={stepBtn}>−</button>
                    <strong>{l.quantity}</strong>
                    <button type="button" onClick={() => setQty(l.key, l.quantity + 1)} style={stepBtn}>+</button>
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
                <button type="button" onClick={() => setStep('checkout')} style={primaryBtn(colors)}>
                  {t(lang, 'order.checkout')}
                </button>
              </>
            )}
          </>
        )}

        {step === 'checkout' && (
          <>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem' }}>
              {(['DELIVERY', 'PICKUP'] as const).map((kind) => (
                <button key={kind} type="button" onClick={() => setForm({ ...form, type: kind })} style={{
                  flex: 1, padding: '0.6rem', borderRadius: 10, cursor: 'pointer', fontWeight: 700,
                  border: `2px solid ${form.type === kind ? colors.accent : colors.fg + '33'}`,
                  background: form.type === kind ? `${colors.accent}14` : 'transparent', color: colors.fg,
                }}>
                  {t(lang, kind === 'DELIVERY' ? 'order.delivery' : 'order.pickup')}
                </button>
              ))}
            </div>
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
                {errors.zone && <span role="alert" style={{ color: '#c0392b', fontSize: '0.78rem' }}>{errors.zone}</span>}
                {minOrderShort > 0 && (
                  <p role="alert" style={{ color: '#c0392b', fontSize: '0.8rem', marginTop: '0.35rem' }}>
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
            {submitError && <p role="alert" style={{ color: '#c0392b', fontSize: '0.85rem', marginTop: '0.5rem' }}>{submitError}</p>}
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
                ? (form.paymentMethod === 'ONLINE' ? t(lang, 'order.payRedirecting') : t(lang, 'order.placing'))
                : (form.paymentMethod === 'ONLINE' ? t(lang, 'order.payNow') : t(lang, 'order.placeOrder'))}
            </button>
          </>
        )}

        {step === 'done' && placed && (
          <div style={{ textAlign: 'center', padding: '1.4rem 0' }}>
            <p style={{ fontSize: '2.2rem' }} aria-hidden>✓</p>
            <p style={{ fontWeight: 800, fontSize: '1.15rem' }}>{t(lang, 'order.placedBody')}</p>
            <p style={{ marginTop: '0.6rem', fontSize: '1.6rem', fontWeight: 800, color: colors.accent }}>
              #{placed.orderNumber}
            </p>
            <p style={{ marginTop: '0.3rem' }}>{formatPrice(placed.total, currency, lang)}</p>
            {placed.paymentUrl && (
              <a href={placed.paymentUrl} style={{ ...primaryBtn(colors), display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: '0.9rem' }}>
                {t(lang, 'order.payNow')}
              </a>
            )}
            <p style={{ fontSize: '0.82rem', opacity: 0.65, marginTop: '0.8rem' }}>{t(lang, 'order.placedHint')}</p>
            <OrderStatus slug={slug} orderNumber={placed.orderNumber} phone={form.phone} lang={lang} colors={colors} />
          </div>
        )}
      </div>
    </div>
  );
}

function fieldStyle(colors: Props['colors'], invalid: boolean): React.CSSProperties {
  return {
    width: '100%', marginTop: '0.25rem', padding: '0.55rem 0.7rem', borderRadius: 9,
    border: `1.5px solid ${invalid ? '#c0392b' : colors.fg + '33'}`, background: 'transparent',
    color: colors.fg, fontSize: '0.95rem', fontFamily: 'inherit',
  };
}

function primaryBtn(colors: Props['colors']): React.CSSProperties {
  return {
    width: '100%', marginTop: '0.9rem', background: colors.accent, color: colors.bg,
    border: 'none', borderRadius: 10, padding: '0.8rem', fontWeight: 800, fontSize: '1rem', cursor: 'pointer',
  };
}

/* ---------------- Order status (confirmation + returning customer) ---------------- */

const STATUS_KEYS = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'] as const;

interface OrderLookup {
  status: string; type: 'DELIVERY' | 'PICKUP';
  courierName: string | null; courierPhone: string | null;
  paymentMethod?: 'CASH' | 'ONLINE'; paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
}

export function OrderStatus({ slug, orderNumber, phone, lang, colors, onPaymentState }: {
  slug: string; orderNumber: number; phone: string; lang: string; colors: Props['colors'];
  onPaymentState?: (state: { paymentMethod?: string; paymentStatus?: string }) => void;
}) {
  const [order, setOrder] = useState<OrderLookup | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/public/menus/${slug}/orders/${orderNumber}?phone=${encodeURIComponent(phone)}`);
      if (res.ok) {
        const data = await res.json();
        setOrder(data);
        onPaymentState?.({ paymentMethod: data.paymentMethod, paymentStatus: data.paymentStatus });
      }
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void refresh(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [orderNumber]);

  // Live follow: poll while the order is still moving.
  const done = order?.status === 'COMPLETED' || order?.status === 'CANCELLED';
  // While an online payment is pending the customer is watching for it: poll
  // faster than the ordinary status follow.
  const paymentMoving = order?.paymentMethod === 'ONLINE' && order?.paymentStatus === 'PENDING';
  useEffect(() => {
    if (done) return;
    const id = setInterval(() => { void refresh(); }, paymentMoving ? 3000 : 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, orderNumber, paymentMoving]);

  const status = order?.status ?? null;
  const steps = order?.type === 'PICKUP'
    ? ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED']
    : ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'];
  const current = status ? steps.indexOf(status) : -1;

  const payKey = order?.paymentStatus
    ? `order.pay${order.paymentStatus === 'UNPAID' ? 'Unpaid' : order.paymentStatus === 'PENDING' ? 'Pending' : order.paymentStatus === 'PAID' ? 'Paid' : 'Failed'}`
    : null;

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
      {status === 'OUT_FOR_DELIVERY' && order?.courierPhone && (
        <div style={{
          marginTop: '0.7rem', padding: '0.7rem 0.9rem', borderRadius: 12,
          background: `${colors.accent}12`, border: `1.5px solid ${colors.accent}44`,
        }}>
          <p style={{ margin: 0, fontWeight: 800, fontSize: '0.9rem' }}>
            🛵 {t(lang, 'order.courierTitle')}{order.courierName ? ` · ${order.courierName}` : ''}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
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
          </div>
        </div>
      )}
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
function LastOrderChip({ slug, lang, colors }: { slug: string; lang: string; colors: Props['colors'] }) {
  const [last, setLast] = useState<{ orderNumber: number; phone: string } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_ORDER_KEY(slug));
      if (raw) setLast(JSON.parse(raw));
    } catch { /* no last order */ }
    const onFocus = () => {
      try {
        const raw = localStorage.getItem(LAST_ORDER_KEY(slug));
        if (raw) setLast(JSON.parse(raw));
      } catch { /* ignore */ }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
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
          marginTop: '0.4rem', background: colors.card, color: colors.fg, borderRadius: 12,
          padding: '0.8rem', boxShadow: '0 6px 24px rgba(0,0,0,0.2)', minWidth: 190, textAlign: 'center',
        }}>
          <OrderStatus slug={slug} orderNumber={last.orderNumber} phone={last.phone} lang={lang} colors={colors} />
          <button type="button" onClick={() => { try { localStorage.removeItem(LAST_ORDER_KEY(slug)); } catch { /* ignore */ } setLast(null); }}
            style={{ background: 'none', border: 'none', fontSize: '0.75rem', opacity: 0.6, cursor: 'pointer', marginTop: '0.5rem', color: 'inherit' }}>
            {t(lang, 'order.dismiss')}
          </button>
        </div>
      )}
    </div>
  );
}
