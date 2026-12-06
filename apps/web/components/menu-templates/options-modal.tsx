'use client';
import { useEffect, useMemo, useState } from 'react';
import { mediaUrl } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { t, flyToCart, PriceChip } from './ordering';
import type { CartLine, Product, Props } from './ordering';

/**
 * A dish that has sizes or extras opens this before it joins the order: pick a
 * size, pick the extras the shop requires or offers, set the quantity, add.
 */

/* ---------------- Item options modal ---------------- */

export function OptionsModal({ p, lang, currency, colors, onClose, onAdd }: {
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
  const [heroBroken, setHeroBroken] = useState(false);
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

        {heroImg && !heroBroken && (
          <div className="ob-hero">
            <div key={selKey} className="ob-glow" aria-hidden
              style={{ background: `radial-gradient(circle, ${glowColor} 0%, transparent 70%)` }} />
            <img src={heroImg} alt={p.images[0].altText ?? name(p)} onError={() => setHeroBroken(true)}
              ref={(el) => { if (el && el.complete && el.naturalWidth === 0) setHeroBroken(true); }} />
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

        {error && <p role="alert" style={{ color: 'var(--red-600)', fontSize: '0.85rem', marginTop: '0.6rem' }}>{error}</p>}

        <div className="ob-rise" style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', marginTop: '1rem', animationDelay: `${150 + p.modifierGroups.length * 40}ms` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', border: `1.5px solid ${colors.fg}33`, borderRadius: 10, padding: '0.3rem 0.6rem' }}>
            <Stepper value={qty} isRtl={lang === 'ar'} onMinus={() => setQty((q) => Math.max(1, q - 1))} onPlus={() => setQty((q) => Math.min(20, q + 1))} />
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

const roundBtn: React.CSSProperties = { width: 40, height: 40, borderRadius: 999, border: '1.5px solid currentColor', background: 'none', fontSize: '1.3rem', fontWeight: 800, lineHeight: 1, cursor: 'pointer', color: 'inherit', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 };

/** Quantity control. In Arabic the plus sits on the right (first in reading order), the minus on the left. */
export function Stepper({ value, isRtl, onMinus, onPlus }: { value: number; isRtl: boolean; onMinus: () => void; onPlus: () => void }) {
  const minus = <button key="m" type="button" aria-label="−" onClick={onMinus} style={roundBtn}>−</button>;
  const plus = <button key="p" type="button" aria-label="+" onClick={onPlus} style={roundBtn}>+</button>;
  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.7rem' }}>
      {isRtl ? [plus, <strong key="v" style={{ minWidth: '1.5ch', textAlign: 'center', fontSize: '1.05rem' }}>{value}</strong>, minus]
        : [minus, <strong key="v" style={{ minWidth: '1.5ch', textAlign: 'center', fontSize: '1.05rem' }}>{value}</strong>, plus]}
    </div>
  );
}

export const stepBtn: React.CSSProperties = { background: 'none', border: 'none', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer', padding: '0 0.4rem', color: 'inherit' };
