'use client';
import { useEffect, useState } from 'react';
import { mediaUrl } from '../../lib/api';
import { menuT as translate } from '../../lib/i18n/menu-strings';
import { type PublicMenuData, type Product, type Category, type Ctx, pName, pDesc, cName, pickName, pickDesc, price, surfaceStyle } from './shared';
import { AddButton } from './ordering';
import ZoomableImage from './ZoomableImage';

/**
 * The photo-card template: a recipe-app shelf of cards with its own banner,
 * pill navigation and rows. Everything here is used only by that template.
 */

/* ---------------- Photo Cards (flavio): the reference's recipe-app spirit ----------------
   Big photo cards with soft shadows and small info chips, a promo banner drawn
   in our own line art, a pill category bar with icons, and two highlight rows.
   Nothing here copies the reference's assets: the illustration and the icons
   are drawn for this template. */

export const FLAVIO_ICONS = [
  <><circle key="a" cx="12" cy="12" r="9" /><circle key="b" cx="12" cy="12" r="4.5" /></>,
  <><path key="a" d="M5 7h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V7z" /><path key="b" d="M16 8h1.5a2.5 2.5 0 0 1 0 5H16" /></>,
  <><path key="a" d="M4 20c0-8 6-14 16-15 0 10-6 15-13 15H4z" /><path key="b" d="M9 20c1-5 4-8 8-10" /></>,
  <><path key="a" d="M4 13c0-4 3.6-7 8-7s8 3 8 7-3.6 7-8 7-8-3-8-7z" /><path key="b" d="M9 8c-.8 3-.8 7 0 10M15 8c.8 3 .8 7 0 10" /></>,
  <><path key="a" d="M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z" /></>,
  <><path key="a" d="M4 20h16v-6H4z" /><path key="b" d="M6 14V9m6 5V8m6 6V9" /></>,
  <><path key="a" d="M10 3h4v4l2 3v11H8V10l2-3V3z" /></>,
  <><path key="a" d="M12 3.5l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.9l6-.8L12 3.5z" /></>,
];

export function FlavioIcon({ i, size = 16 }: { i: number; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {FLAVIO_ICONS[i % FLAVIO_ICONS.length]}
    </svg>
  );
}

/** A dish with no photo still gets a designed panel, not a grey box. */
export function FlavioPhoto({ p, ctx, ratio }: { p: Product; ctx: Ctx; ratio: string }) {
  const img = mediaUrl(p.images[0]?.url);
  const fallback = (
    <div className="flavio-ph" aria-hidden style={{
      aspectRatio: ratio, width: '100%', borderRadius: `calc(${ctx.tpl.radius} - 6px)`,
      background: `linear-gradient(135deg, ${ctx.colors.accent}22, ${ctx.colors.accent}0d)`,
      color: ctx.colors.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative',
    }}>
      <svg width="46%" height="46%" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.1"
        strokeLinecap="round" style={{ opacity: 0.45 }}>
        <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" />
      </svg>
      <span style={{ position: 'absolute', fontWeight: 900, fontSize: '1.35rem', opacity: 0.85 }}>
        {pName(p, ctx.lang).trim().charAt(0)}
      </span>
    </div>
  );
  if (!img) return fallback;
  return (
    <ZoomableImage src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)}
      style={{ width: '100%', aspectRatio: ratio, objectFit: 'cover', borderRadius: `calc(${ctx.tpl.radius} - 6px)` }}
      fallback={fallback} />
  );
}

export function FlavioChip({ children, ctx, tone }: { children: React.ReactNode; ctx: Ctx; tone?: 'accent' }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '0.28rem', whiteSpace: 'nowrap',
      fontSize: '0.72rem', fontWeight: 700, padding: '0.22rem 0.5rem', borderRadius: 999,
      background: tone === 'accent' ? ctx.colors.accent : `${ctx.colors.fg}0f`,
      color: tone === 'accent' ? ctx.colors.bg : ctx.colors.fg,
    }}>{children}</span>
  );
}

export function FlavioItem({ p, ctx, prepMinutes }: { p: Product; ctx: Ctx; prepMinutes?: number | null }) {
  const lang3 = ctx.lang === 'fr' ? 'fr' : ctx.lang === 'en' ? 'en' : 'ar';
  return (
    <article className="flavio-card" style={{
      ...surfaceStyle(ctx), padding: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.55rem',
      boxShadow: '0 10px 24px -18px rgba(0,0,0,0.55)', opacity: p.isAvailable ? 1 : 0.55,
    }}>
      <div style={{ position: 'relative' }}>
        <FlavioPhoto p={p} ctx={ctx} ratio="16/11" />
        {ctx.onAdd && (
          <div style={{ position: 'absolute', insetInlineEnd: '0.35rem', bottom: '0.35rem' }}>
            <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />
          </div>
        )}
      </div>
      <div style={{ padding: '0 0.3rem 0.3rem' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: ctx.tpl.nameWeight, lineHeight: 1.35 }}>{pName(p, ctx.lang)}</h3>
        {pDesc(p, ctx.lang) && (
          <p style={{
            fontSize: '0.8rem', opacity: 0.68, marginTop: '0.2rem', lineHeight: 1.55,
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>{pDesc(p, ctx.lang)}</p>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.5rem', alignItems: 'center' }}>
          <FlavioChip ctx={ctx} tone="accent">{price(p, ctx)}</FlavioChip>
          {prepMinutes ? <FlavioChip ctx={ctx}>{prepMinutes} {translate(lang3, 'orders.minutesAgo')}</FlavioChip> : null}
          {p.variants.length > 0 && <FlavioChip ctx={ctx}>{p.variants.length} {lang3 === 'en' ? 'sizes' : lang3 === 'fr' ? 'tailles' : 'أحجام'}</FlavioChip>}
          {p.modifierGroups.length > 0 && <FlavioChip ctx={ctx}>{lang3 === 'en' ? 'extras' : lang3 === 'fr' ? 'options' : 'إضافات'}</FlavioChip>}
          {!p.isAvailable && <FlavioChip ctx={ctx}>{lang3 === 'en' ? 'sold out' : lang3 === 'fr' ? 'épuisé' : 'خلص'}</FlavioChip>}
        </div>
      </div>
    </article>
  );
}

/** The banner: our own line-art plate, the menu's name and a promo line. */
export function FlavioBanner({ ctx, restaurant, menu, firstCatId }: {
  ctx: Ctx; restaurant: PublicMenuData['restaurant']; menu: PublicMenuData['menu']; firstCatId?: string;
}) {
  const lang3 = ctx.lang === 'fr' ? 'fr' : ctx.lang === 'en' ? 'en' : 'ar';
  const menuName = pickName(menu.name, menu.nameEn, menu.nameFr, ctx.lang);
  const promo = pickDesc(restaurant.description, restaurant.descriptionEn, restaurant.descriptionFr, ctx.lang);
  const prep = restaurant.prepMinutes;
  return (
    <div style={{
      position: 'relative', overflow: 'hidden', borderRadius: `calc(${ctx.tpl.radius} + 4px)`,
      background: `linear-gradient(120deg, ${ctx.colors.accent}, ${ctx.colors.accent}bb)`,
      color: ctx.colors.bg, padding: '1.05rem 1.15rem', marginBottom: '1.1rem',
      boxShadow: `0 18px 40px -26px ${ctx.colors.accent}`,
      display: 'flex', alignItems: 'center', gap: '0.9rem', minHeight: 124,
    }}>
      <svg aria-hidden width="104" height="104" viewBox="0 0 120 120" fill="none" stroke="currentColor"
        strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
        style={{ position: 'absolute', insetInlineEnd: -8, top: -6, opacity: 0.22 }}>
        <circle cx="60" cy="62" r="34" />
        <circle cx="60" cy="62" r="21" />
        <path d="M28 20v14a8 8 0 0 0 16 0V20M36 20v78" />
        <path d="M92 20c-8 6-12 16-12 28v8h12v42" />
      </svg>
      <div style={{ position: 'relative', flex: 1, minWidth: 0, paddingInlineEnd: 88 }}>
        <p style={{ margin: 0, fontSize: '0.74rem', fontWeight: 800, letterSpacing: ctx.isRtl ? 0 : '0.1em', opacity: 0.82, textTransform: ctx.isRtl ? 'none' : 'uppercase' }}>
          {menuName}
        </p>
        <h2 style={{ margin: '0.25rem 0 0', fontSize: '1.24rem', fontWeight: 900, lineHeight: 1.3 }}>
          {promo ?? translate(lang3, 'menu.browse')}
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
          {prep ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.76rem', fontWeight: 700, background: `${ctx.colors.bg}22`, borderRadius: 999, padding: '0.25rem 0.6rem' }}>
              {translate(lang3, 'order.prepTime')} {prep} {translate(lang3, 'orders.minutesAgo')}
            </span>
          ) : null}
          {promo ? (
            <button type="button"
              onClick={() => { const el = firstCatId ? document.getElementById(`cat-${firstCatId}`) : null; el?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
              style={{
                border: `1.5px solid ${ctx.colors.bg}66`, background: ctx.colors.bg, color: ctx.colors.accent,
                borderRadius: 999, padding: '0.32rem 0.85rem', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer',
              }}>
              {translate(lang3, 'menu.browse')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Pill category bar: icons, horizontal scroll, the active pill filled. */
export function FlavioPillNav({ categories, ctx }: { categories: Category[]; ctx: Ctx }) {
  const [active, setActive] = useState(categories[0]?.id ?? '');
  useEffect(() => {
    const obs = new IntersectionObserver((entries) => {
      const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      const id = hit?.target.id.replace('cat-', '');
      if (id) setActive(id);
    }, { threshold: [0.2, 0.5] });
    categories.forEach((c) => {
      const el = document.getElementById(`cat-${c.id}`);
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
  }, [categories]);
  return (
    <div className="flavio-pills" role="tablist"
      style={{ display: 'flex', gap: '0.45rem', overflowX: 'auto', paddingBottom: '0.35rem', marginBottom: '1.2rem', scrollbarWidth: 'none' }}>
      {categories.map((c, i) => {
        const on = active === c.id;
        return (
          <button key={c.id} type="button" role="tab" aria-selected={on}
            onClick={() => document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className={`flavio-pill${on ? ' is-on' : ''}`}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap',
              padding: '0.5rem 0.85rem', borderRadius: 999, cursor: 'pointer', fontSize: '0.85rem', fontWeight: 700,
              border: `1.5px solid ${on ? ctx.colors.accent : ctx.colors.fg + '22'}`,
              background: on ? ctx.colors.accent : ctx.colors.card,
              color: on ? ctx.colors.bg : ctx.colors.fg,
            }}>
            <FlavioIcon i={i} />
            {cName(c, ctx.lang)}
          </button>
        );
      })}
    </div>
  );
}

/** Two highlight rows above the full menu: what has a photo, then what leads. */
export function FlavioRows({ products, ctx, prepMinutes }: { products: Product[]; ctx: Ctx; prepMinutes?: number | null }) {
  const lang3 = ctx.lang === 'fr' ? 'fr' : ctx.lang === 'en' ? 'en' : 'ar';
  const featured = products.filter((p) => p.isAvailable && p.images.length > 0).slice(0, 6);
  const shown = new Set(featured.map((p) => p.id));
  const popular = products.filter((p) => p.isAvailable && !shown.has(p.id)).slice(0, 6);
  const row = (label: string, list: Product[]) => {
    if (list.length < 2) return null;
    return (
      <section key={label} style={{ marginBottom: '1.4rem' }}>
        <h2 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 0.6rem' }}>{label}</h2>
        <div className="flavio-row" style={{ display: 'flex', gap: '0.7rem', overflowX: 'auto', paddingBottom: '0.4rem', scrollbarWidth: 'none' }}>
          {list.map((p) => (
            <div key={p.id} className="flavio-card" style={{ ...surfaceStyle(ctx), width: 186, flexShrink: 0, padding: '0.45rem' }}>
              <FlavioPhoto p={p} ctx={ctx} ratio="4/3" />
              <div style={{ padding: '0.4rem 0.15rem 0.15rem' }}>
                <h3 style={{ fontSize: '0.86rem', fontWeight: 700, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pName(p, ctx.lang)}</h3>
                <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.3rem', alignItems: 'center' }}>
                  <FlavioChip ctx={ctx} tone="accent">{price(p, ctx)}</FlavioChip>
                  {prepMinutes ? <FlavioChip ctx={ctx}>{prepMinutes} {translate(lang3, 'orders.minutesAgo')}</FlavioChip> : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  };
  return (
    <>
      {row(translate(lang3, 'menu.featured'), featured)}
      {row(translate(lang3, 'menu.popular'), popular)}
    </>
  );
}
