'use client';
import { useEffect, useRef, useState } from 'react';
import { formatPrice } from '../../lib/format';
import { API_URL, mediaUrl } from '../../lib/api';
import type { MenuTemplate } from '../../lib/templates';
import { menuT as translate, registerMenuStrings, type MenuStrings } from '../../lib/i18n/menu-strings';
import MenuLanguageToggle from '../MenuLanguageToggle';
import ThemeGlow from '../ThemeGlow';
import { AddButton, OrderingLayer } from './ordering';
import type { TableCtx } from './ordering';
import ZoomableImage from './ZoomableImage';

export interface PublicMenuData {
  openNow: boolean;
  /** Restaurant-local civil time of the next opening; null when open, always-open, or no open day this week. */
  nextOpen: { localDate: string; localTime: string; today: string } | null;
  restaurant: {
    name: string; nameEn?: string | null; nameFr?: string | null;
    description?: string | null; descriptionEn?: string | null; descriptionFr?: string | null;
    slug: string; currency: string; locale: string; logoUrl: string | null;
    prepMinutes?: number | null;
    onlinePayment?: boolean;
    deliveryZones?: Array<{ id: string; name: string; fee: string; minOrder: string; etaMinutes: number | null }>;
  };
  menu: {
    name: string; nameEn?: string | null; nameFr?: string | null;
    categories: Array<{
      id: string; name: string; nameEn: string | null; nameFr: string | null;
      products: Array<{
        id: string; name: string; nameEn: string | null; nameFr: string | null;
        description: string | null; descriptionEn: string | null; descriptionFr: string | null;
        basePrice: string; isAvailable: boolean;
        images: Array<{ url: string; altText: string | null }>;
        variants: Array<{ id: string; name: string; nameEn: string | null; nameFr?: string | null; price: string }>;
        modifierGroups: Array<{
          id: string; name: string; nameEn?: string | null; nameFr?: string | null; minSelections: number; maxSelections: number;
          options: Array<{ id: string; name: string; nameEn?: string | null; nameFr?: string | null; priceAdjustment: string }>;
        }>;
      }>;
    }>;
  };
}

type Product = PublicMenuData['menu']['categories'][number]['products'][number];
type Category = PublicMenuData['menu']['categories'][number];

interface Ctx {
  onAdd?: (p: Product) => void;
  /** Dashboard picker thumbnail: non-interactive, auto-advances the slider. */
  preview?: boolean;
  tpl: MenuTemplate;
  isRtl: boolean;
  lang: string;
  currency: string;
  locale: string;
  colors: { bg: string; fg: string; card: string; accent: string };
  /** Outside the owner's opening hours: browsing stays on, adding does not. */
  closed?: boolean;
  /** Kitchen prep time, shown as an info chip on the photo-card template. */
  prepMinutes?: number | null;
}

/** "opens today at 6 PM" style line from the restaurant-local civil times. */
export function formatNextOpen(nextOpen: NonNullable<PublicMenuData['nextOpen']>, lang: string): string {
  const locale = lang === 'fr' ? 'fr-FR' : lang === 'en' ? 'en-US' : 'ar-EG';
  const dayDiff = Math.round((Date.parse(`${nextOpen.localDate}T00:00:00Z`) - Date.parse(`${nextOpen.today}T00:00:00Z`)) / 86_400_000);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
    .format(new Date(`${nextOpen.localDate}T00:00:00Z`));
  const dayWord = dayDiff === 0 ? translate(lang, 'menu.todayWord')
    : dayDiff === 1 ? translate(lang, 'menu.tomorrowWord')
    : `${translate(lang, 'menu.onDay')} ${weekday}`.trim();
  const [hh, mm] = nextOpen.localTime.split(':').map(Number);
  const time = new Intl.DateTimeFormat(locale, {
    hour: 'numeric', minute: '2-digit', timeZone: 'UTC', hour12: lang !== 'fr',
  }).format(new Date(Date.UTC(2020, 0, 1, hh, mm)));
  return `${translate(lang, 'menu.opens')} ${dayWord} ${translate(lang, 'menu.atTime')} ${time}`;
}

// Names must render (they are how the customer orders), so a missing
// translation falls back: requested language -> English -> Arabic base.
// Descriptions are optional context: in English/French a missing translation
// shows NOTHING instead of injecting Arabic into a non-Arabic menu.
function pName(p: Product, lang: string) {
  if (lang === 'fr') return p.nameFr ?? p.nameEn ?? p.name;
  return lang === 'ar' ? p.name : p.nameEn ?? p.name;
}
function pDesc(p: Product, lang: string): string | null {
  if (lang === 'fr') return p.descriptionFr ?? p.descriptionEn ?? null;
  if (lang === 'ar') return p.description;
  return p.descriptionEn ?? null;
}
function cName(c: Category, lang: string) {
  if (lang === 'fr') return c.nameFr ?? c.nameEn ?? c.name;
  return lang === 'ar' ? c.name : c.nameEn ?? c.name;
}
function vName(v: { name: string; nameEn: string | null; nameFr?: string | null }, lang: string) {
  if (lang === 'fr') return v.nameFr ?? v.nameEn ?? v.name;
  return lang === 'ar' ? v.name : v.nameEn ?? v.name;
}
function gName(g: { name: string; nameEn?: string | null; nameFr?: string | null }, lang: string) {
  if (lang === 'fr') return g.nameFr ?? g.nameEn ?? g.name;
  return lang === 'ar' ? g.name : g.nameEn ?? g.name;
}
function oName(o: { name: string; nameEn?: string | null; nameFr?: string | null }, lang: string) {
  if (lang === 'fr') return o.nameFr ?? o.nameEn ?? o.name;
  return lang === 'ar' ? o.name : o.nameEn ?? o.name;
}
function pickName(base: string, en: string | null | undefined, fr: string | null | undefined, lang: string) {
  if (lang === 'fr') return fr ?? en ?? base;
  return lang === 'ar' ? base : en ?? base;
}
function pickDesc(base: string | null | undefined, en: string | null | undefined, fr: string | null | undefined, lang: string): string | null {
  if (lang === 'fr') return fr ?? en ?? null;
  if (lang === 'ar') return base ?? null;
  return en ?? null;
}

function price(p: Product, ctx: Ctx) {
  return formatPrice(p.basePrice, ctx.currency, ctx.locale);
}

function surfaceStyle(ctx: Ctx): React.CSSProperties {
  const { surface, colors, radius } = { surface: ctx.tpl.surface, colors: ctx.colors, radius: ctx.tpl.radius };
  const base: React.CSSProperties = { background: colors.card, borderRadius: radius };
  if (surface === 'shadow') return { ...base, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' };
  if (surface === 'bordered') return { ...base, border: `1.5px solid ${ctx.colors.accent}33` };
  if (surface === 'flat') return base;
  return {}; // none
}

/** Placeholder tile when a photo-led layout has no photo: initial on tint. */
function LetterTile({ name, ctx, style }: { name: string; ctx: Ctx; style?: React.CSSProperties }) {
  return (
    <div aria-hidden style={{
      background: `${ctx.colors.accent}1f`, color: ctx.colors.accent,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontWeight: 800, fontSize: '1.6rem', flexShrink: 0, ...style,
    }}>
      {name.trim().charAt(0)}
    </div>
  );
}

function Thumb({ p, ctx, size }: { p: Product; ctx: Ctx; size: number }) {
  const img = mediaUrl(p.images[0]?.url);
  if (!img) return <LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: size, height: size, borderRadius: Math.min(12, size / 5) }} />;
  return (
    <ZoomableImage src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} width={size} height={size}
      style={{ borderRadius: Math.min(12, size / 5), objectFit: 'cover', flexShrink: 0 }}
      fallback={<LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: size, height: size, borderRadius: Math.min(12, size / 5) }} />} />
  );
}

function Extras({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <>
      {p.variants.length > 0 && (
        <ul style={{ listStyle: 'none', marginTop: '0.5rem', fontSize: '0.88rem', display: 'grid', gap: '0.2rem' }}>
          {p.variants.map((v) => (
            <li key={v.id} style={{ display: 'flex', justifyContent: 'space-between', opacity: 0.9 }}>
              <span>{vName(v, ctx.lang)}</span>
              <span style={{ fontWeight: 600 }}>{formatPrice(v.price, ctx.currency, ctx.locale)}</span>
            </li>
          ))}
        </ul>
      )}
      {p.modifierGroups.map((g) => (
        <div key={g.id} style={{ marginTop: '0.45rem', fontSize: '0.84rem', opacity: 0.8 }}>
          <span style={{ fontWeight: 700 }}>{gName(g, ctx.lang)}: </span>
          {g.options.map((o) => oName(o, ctx.lang)).join(ctx.isRtl ? '، ' : ', ')}
        </div>
      ))}
    </>
  );
}

/* ---------------- Layouts ---------------- */

function ListItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <article style={{ ...surfaceStyle(ctx), padding: '1rem', display: 'flex', gap: '0.95rem', alignItems: 'flex-start' }}>
      <Thumb p={p} ctx={ctx} size={84} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
          <h3 style={{ fontSize: '1.02rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
          <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
        </div>
        {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.88rem', opacity: 0.72, marginTop: '0.25rem', lineHeight: 1.6 }}>{pDesc(p, ctx.lang)}</p>}
        <Extras p={p} ctx={ctx} />
      </div>
    </article>
  );
}

function GridItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  const img = mediaUrl(p.images[0]?.url);
  return (
    <article style={{ ...surfaceStyle(ctx), overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {img
        ? <ZoomableImage src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover' }}
            fallback={<LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: '100%', aspectRatio: '4/3' }} />} />
        : <LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: '100%', aspectRatio: '4/3' }} />}
      <div style={{ padding: '0.8rem' }}>
        <h3 style={{ fontSize: '0.95rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
        {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.8rem', opacity: 0.7, marginTop: '0.2rem', lineHeight: 1.55, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{pDesc(p, ctx.lang)}</p>}
        <strong style={{ color: ctx.colors.accent, display: 'block', marginTop: '0.45rem' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
      </div>
    </article>
  );
}

function CompactItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <article style={{ padding: '0.55rem 0' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
        <h3 style={{ fontSize: '0.98rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
        <span aria-hidden style={{ flex: 1, borderBottom: `2px dotted ${ctx.colors.fg}44`, transform: 'translateY(-3px)' }} />
        <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
      </div>
      {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.82rem', opacity: 0.68, marginTop: '0.15rem', lineHeight: 1.55 }}>{pDesc(p, ctx.lang)}</p>}
    </article>
  );
}

function HeroItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  const img = mediaUrl(p.images[0]?.url);
  return (
    <article style={{ ...surfaceStyle(ctx), overflow: 'hidden' }}>
      {img
        ? <ZoomableImage src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }}
            fallback={<LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: '100%', aspectRatio: '16/9', fontSize: '2.4rem' }} />} />
        : <LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: '100%', aspectRatio: '16/9', fontSize: '2.4rem' }} />}
      <div style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
          <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap', fontSize: '1.05rem' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
        </div>
        {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.88rem', opacity: 0.72, marginTop: '0.3rem', lineHeight: 1.6 }}>{pDesc(p, ctx.lang)}</p>}
        <Extras p={p} ctx={ctx} />
      </div>
    </article>
  );
}

function ElegantItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <article style={{ textAlign: 'center', padding: '0.9rem 0' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
        <h3 style={{ fontSize: '1.02rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
        <span aria-hidden style={{ flex: 1, borderBottom: `1px dotted ${ctx.colors.accent}88`, transform: 'translateY(-4px)' }} />
        <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
      </div>
      {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.84rem', opacity: 0.7, marginTop: '0.2rem', lineHeight: 1.6, maxWidth: 420, marginInline: 'auto' }}>{pDesc(p, ctx.lang)}</p>}
    </article>
  );
}

function BoardItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <article style={{ ...surfaceStyle(ctx), padding: '0.9rem 1rem', borderStyle: 'dashed' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
        <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
      </div>
      {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.84rem', opacity: 0.75, marginTop: '0.2rem', lineHeight: 1.55 }}>{pDesc(p, ctx.lang)}</p>}
    </article>
  );
}

function MagazineItem({ p, ctx, flip }: { p: Product; ctx: Ctx; flip: boolean }) {
  const img = mediaUrl(p.images[0]?.url);
  const visual = img
    ? <ZoomableImage src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} width={104} height={104} style={{ borderRadius: ctx.tpl.radius, objectFit: 'cover', flexShrink: 0 }} />
    : <LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: 104, height: 104, borderRadius: ctx.tpl.radius }} />;
  return (
    <article style={{ ...surfaceStyle(ctx), padding: '0.9rem', display: 'flex', gap: '0.9rem', flexDirection: flip ? 'row-reverse' : 'row' }}>
      {visual}
      <div style={{ flex: 1, minWidth: 0 }}>
        <h3 style={{ fontSize: '1rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
        {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.84rem', opacity: 0.72, marginTop: '0.2rem', lineHeight: 1.55 }}>{pDesc(p, ctx.lang)}</p>}
        <strong style={{ color: ctx.colors.accent, display: 'block', marginTop: '0.35rem' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
      </div>
    </article>
  );
}

function BistroItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <article style={{ padding: '0.7rem 0', borderBottom: `1px solid ${ctx.colors.fg}18` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
        <h3 style={{ fontSize: '0.98rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
        <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
      </div>
      {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.82rem', opacity: 0.68, marginTop: '0.15rem', lineHeight: 1.5 }}>{pDesc(p, ctx.lang)}</p>}
    </article>
  );
}

function MinimalItem({ p, ctx }: { p: Product; ctx: Ctx }) {
  return (
    <article style={{ padding: '1rem 0', borderBottom: `1px solid ${ctx.colors.fg}14`, display: 'flex', gap: '0.8rem', alignItems: 'center' }}>
      <Thumb p={p} ctx={ctx} size={56} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
          <strong style={{ color: ctx.colors.accent, whiteSpace: 'nowrap' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
        </div>
        {pDesc(p, ctx.lang) && <p style={{ fontSize: '0.82rem', opacity: 0.66, marginTop: '0.1rem', lineHeight: 1.5 }}>{pDesc(p, ctx.lang)}</p>}
      </div>
    </article>
  );
}

/* ---------------- Sections ---------------- */

function CategoryHeader({ c, ctx }: { c: Category; ctx: Ctx }) {
  const name = cName(c, ctx.lang);
  if (ctx.tpl.header === 'ornate') {
    return (
      <h2 style={{ textAlign: 'center', fontSize: '1.25rem', fontWeight: 700, margin: '2.4rem 0 1rem', color: ctx.colors.accent }}>
        <span aria-hidden style={{ marginInlineEnd: '0.6rem' }}>◆</span>
        {name}
        <span aria-hidden style={{ marginInlineStart: '0.6rem' }}>◆</span>
      </h2>
    );
  }
  if (ctx.tpl.header === 'minimal') {
    return <h2 style={{ fontSize: '0.85rem', fontWeight: 700, letterSpacing: ctx.isRtl ? 0 : '0.08em', textTransform: ctx.isRtl ? 'none' : 'uppercase', opacity: 0.6, margin: '1.8rem 0 0.4rem' }}>{name}</h2>;
  }
  if (ctx.tpl.header === 'banner') {
    return (
      <h2 style={{
        background: ctx.colors.accent, color: ctx.colors.bg, fontSize: '1.05rem', fontWeight: 700,
        padding: '0.5rem 1rem', borderRadius: ctx.tpl.radius, margin: '1.8rem 0 0.9rem',
      }}>{name}</h2>
    );
  }
  return (
    <h2 style={{ fontSize: '1.15rem', fontWeight: 800, margin: '2rem 0 0.9rem', display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
      <span style={{ width: 26, height: 3, background: ctx.colors.accent, borderRadius: 2, display: 'inline-block' }} />
      {name}
    </h2>
  );
}

function Items({ c, ctx }: { c: Category; ctx: Ctx }) {
  const layout = ctx.tpl.layout;
  if (layout === 'orbit') {
    return <OrbitCategory c={c} ctx={ctx} />;
  }
  if (layout === 'slider') {
    return <SliderCategory c={c} ctx={ctx} />;
  }
  if (layout === 'grid') {
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.8rem' }}>
        {c.products.map((p) => <GridItem key={p.id} p={p} ctx={ctx} />)}
      </div>
    );
  }
  if (layout === 'flavio') {
    return (
      <div className="flavio-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '0.9rem' }}>
        {c.products.map((p) => <FlavioItem key={p.id} p={p} ctx={ctx} prepMinutes={ctx.prepMinutes} />)}
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gap: layout === 'compact' || layout === 'bistro' || layout === 'minimal' || layout === 'elegant' ? 0 : '0.85rem' }}>
      {c.products.map((p, i) => {
        switch (layout) {
          case 'compact': return <CompactItem key={p.id} p={p} ctx={ctx} />;
          case 'hero': return <HeroItem key={p.id} p={p} ctx={ctx} />;
          case 'elegant': return <ElegantItem key={p.id} p={p} ctx={ctx} />;
          case 'board': return <BoardItem key={p.id} p={p} ctx={ctx} />;
          case 'magazine': return <MagazineItem key={p.id} p={p} ctx={ctx} flip={i % 2 === 1} />;
          case 'bistro': return <BistroItem key={p.id} p={p} ctx={ctx} />;
          case 'minimal': return <MinimalItem key={p.id} p={p} ctx={ctx} />;
          default: return <ListItem key={p.id} p={p} ctx={ctx} />;
        }
      })}
    </div>
  );
}

/* ---------------- Photo Cards (flavio): the reference's recipe-app spirit ----------------
   Big photo cards with soft shadows and small info chips, a promo banner drawn
   in our own line art, a pill category bar with icons, and two highlight rows.
   Nothing here copies the reference's assets: the illustration and the icons
   are drawn for this template. */

const FLAVIO_ICONS = [
  <><circle key="a" cx="12" cy="12" r="9" /><circle key="b" cx="12" cy="12" r="4.5" /></>,
  <><path key="a" d="M5 7h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V7z" /><path key="b" d="M16 8h1.5a2.5 2.5 0 0 1 0 5H16" /></>,
  <><path key="a" d="M4 20c0-8 6-14 16-15 0 10-6 15-13 15H4z" /><path key="b" d="M9 20c1-5 4-8 8-10" /></>,
  <><path key="a" d="M4 13c0-4 3.6-7 8-7s8 3 8 7-3.6 7-8 7-8-3-8-7z" /><path key="b" d="M9 8c-.8 3-.8 7 0 10M15 8c.8 3 .8 7 0 10" /></>,
  <><path key="a" d="M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z" /></>,
  <><path key="a" d="M4 20h16v-6H4z" /><path key="b" d="M6 14V9m6 5V8m6 6V9" /></>,
  <><path key="a" d="M10 3h4v4l2 3v11H8V10l2-3V3z" /></>,
  <><path key="a" d="M12 3.5l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.9l6-.8L12 3.5z" /></>,
];

function FlavioIcon({ i, size = 16 }: { i: number; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {FLAVIO_ICONS[i % FLAVIO_ICONS.length]}
    </svg>
  );
}

/** A dish with no photo still gets a designed panel, not a grey box. */
function FlavioPhoto({ p, ctx, ratio }: { p: Product; ctx: Ctx; ratio: string }) {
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

function FlavioChip({ children, ctx, tone }: { children: React.ReactNode; ctx: Ctx; tone?: 'accent' }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '0.28rem', whiteSpace: 'nowrap',
      fontSize: '0.72rem', fontWeight: 700, padding: '0.22rem 0.5rem', borderRadius: 999,
      background: tone === 'accent' ? ctx.colors.accent : `${ctx.colors.fg}0f`,
      color: tone === 'accent' ? ctx.colors.bg : ctx.colors.fg,
    }}>{children}</span>
  );
}

function FlavioItem({ p, ctx, prepMinutes }: { p: Product; ctx: Ctx; prepMinutes?: number | null }) {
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
function FlavioBanner({ ctx, restaurant, menu, firstCatId }: {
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
function FlavioPillNav({ categories, ctx }: { categories: Category[]; ctx: Ctx }) {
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
function FlavioRows({ products, ctx, prepMinutes }: { products: Product[]; ctx: Ctx; prepMinutes?: number | null }) {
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

/* ---------------- Public menu header: identity hero + sticky bar ----------------
   Replaces the old plain centered header: an accent-tinted identity panel
   (logo, name, description, meta chips, segmented language control, dish
   search) plus a sticky topbar that slides in once the hero scrolls away,
   carrying the restaurant name, language control and a cart entry with a
   count badge. Transform-only slide-in; reduced motion shows it instantly. */
function MenuHeroHeader({ ctx, restaurant, menu, logo, ornate, search, setSearch }: {
  ctx: Ctx;
  restaurant: PublicMenuData['restaurant'];
  menu: PublicMenuData['menu'];
  logo: string | null;
  ornate: boolean;
  search: string;
  setSearch: (s: string) => void;
}) {
  const lang3 = (ctx.lang === 'en' ? 'en' : ctx.lang === 'fr' ? 'fr' : 'ar') as 'ar' | 'en' | 'fr';
  const name = pickName(restaurant.name, restaurant.nameEn, restaurant.nameFr, ctx.lang);
  const desc = pickDesc(restaurant.description, restaurant.descriptionEn, restaurant.descriptionFr, ctx.lang);
  const menuName = pickName(menu.name, menu.nameEn, menu.nameFr, ctx.lang);
  return (
    <header className="menu-hero" style={{ borderRadius: ctx.tpl.radius,
      background: `color-mix(in srgb, ${ctx.colors.accent} 8%, ${ctx.colors.card})`,
      border: `1px solid color-mix(in srgb, ${ctx.colors.accent} 16%, transparent)` }}>
      {logo && (
        <img src={logo} alt={name} width={64} height={64} className="menu-hero-logo"
          style={{ borderRadius: ornate ? ctx.tpl.radius : '50%', borderColor: `color-mix(in srgb, ${ctx.colors.accent} 35%, transparent)` }} />
      )}
      <h1 className="menu-hero-name">{name}</h1>
      {desc && <p className="menu-hero-desc">{desc}</p>}
      <div className="menu-hero-chips">
        {menuName && <span className="menu-hero-chip" style={{ color: ctx.colors.accent,
          background: `color-mix(in srgb, ${ctx.colors.accent} 10%, transparent)` }}>{menuName}</span>}
        {restaurant.prepMinutes ? (
          <span className="menu-hero-chip">⏱ {translate(lang3, 'order.prepTime')} ~{restaurant.prepMinutes} {translate(lang3, 'orders.minutesAgo')}</span>
        ) : null}
      </div>
      <MenuLanguageToggle current={ctx.lang} />
      <div className="menu-hero-search">
        <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder={translate(lang3, 'menu.searchDishes')} aria-label={translate(lang3, 'menu.searchDishes')} />
      </div>
    </header>
  );
}

function StickyMenuBar({ ctx, restaurant, logo, visible, cartCtl }: {
  ctx: Ctx;
  restaurant: PublicMenuData['restaurant'];
  logo: string | null;
  visible: boolean;
  cartCtl?: { count: number; openCart: () => void };
}) {
  const lang3 = (ctx.lang === 'en' ? 'en' : ctx.lang === 'fr' ? 'fr' : 'ar') as 'ar' | 'en' | 'fr';
  const name = pickName(restaurant.name, restaurant.nameEn, restaurant.nameFr, ctx.lang);
  return (
    <div className={'menu-topbar' + (visible ? ' visible' : '')} {...(!visible ? { inert: true } : {})}
      style={{ background: `linear-gradient(color-mix(in srgb, ${ctx.colors.accent} 8%, ${ctx.colors.bg} 78%), color-mix(in srgb, ${ctx.colors.bg} 85%, transparent))`,
        borderBottom: `1px solid color-mix(in srgb, ${ctx.colors.accent} 20%, transparent)`,
        boxShadow: `0 1px 14px color-mix(in srgb, ${ctx.colors.accent} 10%, transparent)`,
        backdropFilter: 'blur(14px) saturate(1.2)', WebkitBackdropFilter: 'blur(14px) saturate(1.2)',
        pointerEvents: visible ? 'auto' : 'none' }}>
      <div className="menu-topbar-id">
        {logo && <img src={logo} alt="" width={26} height={26} style={{ borderRadius: '50%', objectFit: 'cover' }} />}
        <strong>{name}</strong>
      </div>
      <div className="menu-topbar-actions">
        <MenuLanguageToggle current={ctx.lang} />
        {cartCtl && (
          <button type="button" className="menu-cart-btn" onClick={cartCtl.openCart}
            aria-label={translate(lang3, 'order.viewCart')} tabIndex={visible ? 0 : -1}
            style={{ background: ctx.colors.accent }}>
            <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 7h12l1.5 13.5a1 1 0 0 1-1 1.1H5.5a1 1 0 0 1-1-1.1L6 7z" /><path d="M9 10V6a3 3 0 0 1 6 0v4" />
            </svg>
            {cartCtl.count > 0 && <span className="menu-cart-badge">{cartCtl.count}</span>}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- Blendy (smoothie-hero slider) ----------------
   From the user's Blendy smoothie flavour slider hero spec: one full-bleed
   flat-pastel panel per product - a giant ghost word behind the centred
   product photo, smaller floating photos with pointer parallax, a 970ms
   accent panel-wipe between slides, a nav row of product names with an
   underline on the active one, 2.6s autoplay, swipe, mobile column layout.
   Photos are the owner's own (never hotlinked); they are shown as circular
   tiles since we don't do background cut-outs. Reduced motion: no autoplay,
   no wipe, no parallax. */
function BlendyHero({ products, ctx, restaurantName, restaurantLogo }: {
  products: Product[]; ctx: Ctx; restaurantName: string; restaurantLogo: string | null;
}) {
  const n = products.length;
  const [active, setActive] = useState(0);
  const [wipeKey, setWipeKey] = useState(0);
  const [paused, setPaused] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const dragX = useRef<number | null>(null);
  const dragged = useRef(false);
  const wipeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = (i: number) => {
    const next = ((i % n) + n) % n;
    if (next === active) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setActive(next); return; }
    setWipeKey((k) => k + 1);
    if (wipeTimer.current) clearTimeout(wipeTimer.current);
    // swap the slide mid-wipe (the panel covers the transition)
    wipeTimer.current = setTimeout(() => setActive(next), 430);
  };

  // autoplay 2.6s (spec); pauses on hover/focus, hidden tab, reduced motion
  useEffect(() => {
    if (n < 2 || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => { if (!document.hidden) go(active + 1); }, 2600);
    return () => clearInterval(id);
  }, [n, paused, active]);
  useEffect(() => () => { if (wipeTimer.current) clearTimeout(wipeTimer.current); }, []);

  // keep the active nav word visible inside the scrollable row (RTL included)
  useEffect(() => {
    // skip in dashboard template previews and inside the builder's live-preview
    // iframe: scrollIntoView also scrolls the page around us, yanking the
    // builder away from where the owner is working
    if (ctx.preview || window.self !== window.top) return;
    navRef.current?.children[active]?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [ctx.preview, active]);

  if (n === 0) return null;
  const p = products[active];
  const name = pName(p, ctx.lang);
  const desc = pDesc(p, ctx.lang);
  const img = mediaUrl(p.images[0]?.url);
  const floats = [products[(active + 1) % n], products[(active + 2) % n]].filter((x) => x && x.id !== p.id);
  const pastel = (i: number) => [12, 18, 24, 30][i % 4];

  // pointer parallax: transform-only, via CSS vars on the root
  const onMove = (e: React.PointerEvent) => {
    const el = rootRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', String(((e.clientX - (r.left + r.width / 2)) / r.width).toFixed(3)));
    el.style.setProperty('--py', String(((e.clientY - (r.top + r.height / 2)) / r.height).toFixed(3)));
  };
  const onPointerDown = (e: React.PointerEvent) => { dragX.current = e.clientX; dragged.current = false; };
  const onPointerUp = (e: React.PointerEvent) => {
    if (dragX.current === null) return;
    const delta = e.clientX - dragX.current;
    dragX.current = null;
    if (Math.abs(delta) < 44) return;
    dragged.current = true;
    const next = ctx.isRtl ? delta > 0 : delta < 0;
    go(active + (next ? 1 : -1));
  };

  return (
    <section ref={rootRef} className="blendy-hero" aria-roledescription="carousel" aria-label={name}
      onPointerMove={onMove} onPointerDown={onPointerDown} onPointerUp={onPointerUp}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } }}
      style={{ borderRadius: ctx.tpl.radius, background: `color-mix(in srgb, ${ctx.colors.accent} ${pastel(active)}%, #fff)` }}>
      {/* 970ms accent panel wipe, retriggers per slide change; the panel carries
          the restaurant identity (logo when one exists, name always) */}
      <div key={wipeKey} className="blendy-wipe" aria-hidden style={{ background: ctx.colors.accent }}>
        <div className="blendy-wipe-id">
          {restaurantLogo && <img src={restaurantLogo} alt="" className="blendy-wipe-logo" />}
          <span className="blendy-wipe-name">{restaurantName}</span>
        </div>
      </div>

      <nav ref={navRef} className="blendy-nav" aria-label="products">
        {products.map((sp, i) => (
          <button key={sp.id} type="button" className={'blendy-nav-item' + (i === active ? ' active' : '')}
            aria-current={i === active ? 'true' : undefined} onClick={() => go(i)}
            style={{ color: i === active ? ctx.colors.accent : ctx.colors.fg }}>
            {pName(sp, ctx.lang)}
          </button>
        ))}
      </nav>

      <div className="blendy-stage">
        <span className="blendy-word" aria-hidden>{name}</span>
        {floats.map((f, i) => {
          const u = mediaUrl(f.images[0]?.url);
          return u && (
          <img key={f.id} src={u} alt="" aria-hidden className="blendy-float"
            style={{ ['--rot' as string]: i === 0 ? '-12deg' : '9deg', ['--d' as string]: i === 0 ? '14px' : '22px',
              insetInlineStart: i === 0 ? '6%' : undefined, insetInlineEnd: i === 1 ? '7%' : undefined,
              top: i === 0 ? '16%' : undefined, bottom: i === 1 ? '14%' : undefined }} />
          );
        })}
        {img
          ? <img src={img} alt={p.images[0].altText ?? name} className="blendy-product" />
          : <span className="blendy-product blendy-letter" aria-hidden>{name.trim().charAt(0)}</span>}
      </div>

      <div className="blendy-info">
        <h3 className="blendy-name">{name}</h3>
        {desc && <p className="blendy-desc">{desc}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <strong style={{ color: ctx.colors.accent, fontSize: '1.15rem' }}>{price(p, ctx)}</strong>
          {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
        </div>
      </div>

      {n > 1 && <CarouselControls count={n} active={active} onGo={go} ctx={ctx} label={name} />}
    </section>
  );
}

/* ---------------- Orbit (Circular3D ring) ----------------
   From the user's Circular3D recording: products sit on a 3D ring - front
   card sharp with an accent glow, side cards recede tilted and dimmed;
   dots track the front product; arrows, dots, side-card taps and drags
   rotate the ring; it auto-rotates while in view and pauses after any
   interaction. Transform/opacity only; reduced-motion = instant switch,
   no auto-rotate. Colors come from the template/owner palette. */
/** Shared prev/dots/next row for the carousel templates (orbit + slider). */
function CarouselControls({ count, active, onGo, ctx, label }: {
  count: number; active: number; onGo: (i: number) => void; ctx: Ctx; label: string;
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.7rem', marginTop: '0.5rem' }}>
      <button type="button" className="ob-orbit-arrow" aria-label="previous product"
        onClick={() => onGo(active - 1)} disabled={active === 0}
        style={{ background: 'none', border: `1.5px solid ${ctx.colors.accent}55`, color: ctx.colors.fg,
          borderRadius: 999, width: 30, height: 30, cursor: 'pointer', fontSize: '1rem', lineHeight: 1,
          opacity: active === 0 ? 0.35 : 1 }}>
        {ctx.isRtl ? '›' : '‹'}
      </button>
      <div style={{ display: 'flex', gap: 6 }}>
        {Array.from({ length: count }, (_, i) => (
          <button key={i} type="button" className="ob-orbit-dot" aria-label={`${label} ${i + 1}`}
            onClick={() => onGo(i)}
            style={{ width: i === active ? '1.35rem' : '0.5rem', height: '0.5rem', borderRadius: 999,
              border: 'none', cursor: 'pointer', padding: 0,
              background: i === active ? ctx.colors.accent : `${ctx.colors.fg}33` }} />
        ))}
      </div>
      <button type="button" className="ob-orbit-arrow" aria-label="next product"
        onClick={() => onGo(active + 1)} disabled={active === count - 1}
        style={{ background: 'none', border: `1.5px solid ${ctx.colors.accent}55`, color: ctx.colors.fg,
          borderRadius: 999, width: 30, height: 30, cursor: 'pointer', fontSize: '1rem', lineHeight: 1,
          opacity: active === count - 1 ? 0.35 : 1 }}>
        {ctx.isRtl ? '‹' : '›'}
      </button>
    </div>
  );
}

function OrbitCategory({ c, ctx }: { c: Category; ctx: Ctx }) {
  const n = c.products.length;
  const [active, setActive] = useState(0);
  const [pausedUntil, setPausedUntil] = useState(0);
  const [inView, setInView] = useState(false);
  const dirRef = useRef(1);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragX = useRef<number | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((es) => es.forEach((e) => setInView(e.isIntersecting)), { threshold: 0.35 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (n < 2 || !inView) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => {
      if (document.hidden || Date.now() < pausedUntil) return;
      setActive((a) => {
        let d = dirRef.current;
        let next = a + d;
        if (next < 0 || next >= n) { d = -d; next = a + d; dirRef.current = d; }
        return next;
      });
    }, 4500);
    return () => clearInterval(id);
  }, [n, inView, pausedUntil]);

  if (n === 0) return null;
  const go = (i: number) => {
    setActive(Math.max(0, Math.min(n - 1, i)));
    setPausedUntil(Date.now() + 10000);
  };

  const onPointerDown = (e: React.PointerEvent) => { dragX.current = e.clientX; dragged.current = false; };
  const onPointerUp = (e: React.PointerEvent) => {
    if (dragX.current === null) return;
    const delta = e.clientX - dragX.current;
    dragX.current = null;
    if (Math.abs(delta) < 44) return;
    dragged.current = true;
    // RTL: the next product sits physically to the left
    const next = ctx.isRtl ? delta > 0 : delta < 0;
    go(active + (next ? 1 : -1));
  };

  const catName = pickName(c.name, c.nameEn, c.nameFr, ctx.lang);
  return (
    <div style={{ overflowX: 'clip' }}>
      <div ref={stageRef} className="ob-orbit" role="region" aria-roledescription="carousel" aria-label={catName}
        style={{ height: 400, marginBlock: '0.4rem 0.2rem', touchAction: 'pan-y' }}
        onPointerDown={onPointerDown} onPointerUp={onPointerUp}
        onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        {c.products.map((p, i) => {
          const d = i - active;
          const ad = Math.abs(d);
          const off = ad > 2;
          const front = d === 0;
          const needsConfig = p.variants.length > 0 || p.modifierGroups.length > 0;
          const img = mediaUrl(p.images[0]?.url);
          return (
            <article key={p.id} className="ob-orbit-card" aria-hidden={!front}
              onClick={() => { if (!front) go(i); else if (needsConfig && ctx.onAdd) ctx.onAdd(p); }}
              style={{
                width: 'min(240px, 64%)', height: 372,
                transform: `translateX(calc(-50% + ${d * (ctx.isRtl ? -58 : 58)}%)) translateZ(${-ad * 150}px) rotateY(${d * (ctx.isRtl ? 34 : -34)}deg)`,
                opacity: off ? 0 : 1 - ad * 0.28, zIndex: 40 - ad,
                pointerEvents: off ? 'none' : 'auto',
                cursor: front ? (needsConfig ? 'pointer' : 'default') : 'pointer',
                background: ctx.colors.card, borderRadius: ctx.tpl.radius, overflow: 'hidden',
                boxShadow: front ? `0 18px 44px -12px ${ctx.colors.accent}66` : '0 8px 24px rgba(0,0,0,0.35)',
                display: 'flex', flexDirection: 'column',
              }}>
              {img
                ? <img src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} className="menu-zoomable"
                    style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', display: 'block' }} />
                : <LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: '100%', aspectRatio: '4/3', fontSize: '3rem' }} />}
              <div style={{ padding: '0.75rem 0.85rem', display: 'flex', flexDirection: 'column', flex: 1 }}>
                <h3 style={{ fontSize: '1rem', fontWeight: ctx.tpl.nameWeight }}>{pName(p, ctx.lang)}</h3>
                {pDesc(p, ctx.lang) && (
                  <p style={{ fontSize: '0.78rem', opacity: 0.7, marginTop: '0.25rem', lineHeight: 1.55,
                    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {pDesc(p, ctx.lang)}
                  </p>
                )}
                <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.5rem' }}>
                  <strong style={{ color: ctx.colors.accent, fontSize: '0.95rem' }}>{price(p, ctx)}</strong>
                  {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {n > 1 && <CarouselControls count={n} active={active} onGo={go} ctx={ctx} label={catName} />}
    </div>
  );
}

/* ---------------- Slider (full-bleed product slider) ----------------
   From the user's Slider Layout recording: one product per slide - giant
   name, small description, sharp photo on the side, and the adjacent
   products' photos peeking in BLURRED at the corners. Slides sit on a
   track that slides with a smooth transform; arrows, dots and drags
   navigate. Slide panels tint from the template accent (color system,
   not the recording's per-slide colors). Reduced-motion = instant. */
function SliderCategory({ c, ctx }: { c: Category; ctx: Ctx }) {
  const n = c.products.length;
  const [active, setActive] = useState(0);
  const [inView, setInView] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragX = useRef<number | null>(null);
  const dragged = useRef(false);

  // Dashboard picker thumbnail: slide on its own so the owner sees the
  // motion. Only in preview, only in view, never with reduced motion.
  useEffect(() => {
    if (!ctx.preview) return;
    const el = rootRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((es) => es.forEach((e) => setInView(e.isIntersecting)), { threshold: 0.3 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [ctx.preview]);
  useEffect(() => {
    if (!ctx.preview || n < 2 || !inView) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => {
      if (document.hidden) return;
      setActive((a) => (a + 1 >= n ? 0 : a + 1));
    }, 3000);
    return () => clearInterval(id);
  }, [ctx.preview, n, inView]);

  if (n === 0) return null;
  const go = (i: number) => setActive(Math.max(0, Math.min(n - 1, i)));

  const onPointerDown = (e: React.PointerEvent) => { dragX.current = e.clientX; dragged.current = false; };
  const onPointerUp = (e: React.PointerEvent) => {
    if (dragX.current === null) return;
    const delta = e.clientX - dragX.current;
    dragX.current = null;
    if (Math.abs(delta) < 44) return;
    dragged.current = true;
    const next = ctx.isRtl ? delta > 0 : delta < 0;
    go(active + (next ? 1 : -1));
  };

  const catName = pickName(c.name, c.nameEn, c.nameFr, ctx.lang);
  const ghost = (idx: number) => mediaUrl(c.products[idx]?.images[0]?.url);
  return (
    <div ref={rootRef}>
      <div role="region" aria-roledescription="carousel" aria-label={catName}
        style={{ overflowX: 'clip', borderRadius: ctx.tpl.radius, touchAction: 'pan-y' }}
        onPointerDown={onPointerDown} onPointerUp={onPointerUp}
        onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        <div className="ob-slider-track"
          style={{ display: 'flex', transform: `translateX(${(ctx.isRtl ? 1 : -1) * active * 100}%)` }}>
          {c.products.map((p, i) => {
            const img = mediaUrl(p.images[0]?.url);
            const prevImg = n > 1 ? ghost((i - 1 + n) % n) : null;
            const nextImg = n > 1 ? ghost((i + 1) % n) : null;
            const desc = pDesc(p, ctx.lang);
            const needsConfig = p.variants.length > 0 || p.modifierGroups.length > 0;
            return (
              <div key={p.id} aria-hidden={i !== active}
                style={{ width: '100%', flexShrink: 0, position: 'relative', minHeight: 320, overflow: 'hidden',
                  background: `color-mix(in srgb, ${ctx.colors.accent} 10%, ${ctx.colors.bg})`,
                  padding: '1.7rem 1.2rem', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                {prevImg && (
                  <img src={prevImg} alt="" aria-hidden className="ob-slider-ghost"
                    style={{ position: 'absolute', top: '-13%', insetInlineStart: '-7%', width: '34%',
                      aspectRatio: '4/3', objectFit: 'cover', borderRadius: 14, transform: 'rotate(-10deg)' }} />
                )}
                {nextImg && (
                  <img src={nextImg} alt="" aria-hidden className="ob-slider-ghost"
                    style={{ position: 'absolute', bottom: '-15%', insetInlineEnd: '-5%', width: '30%',
                      aspectRatio: '4/3', objectFit: 'cover', borderRadius: 14, transform: 'rotate(8deg)' }} />
                )}
                <div style={{ position: 'relative', zIndex: 1, maxWidth: '56%' }}>
                  <h3 style={{ fontSize: 'clamp(1.6rem, 7vw, 2.3rem)', fontWeight: 800, lineHeight: 1.18 }}>
                    {pName(p, ctx.lang)}
                  </h3>
                  {desc && (
                    <p style={{ fontSize: '0.8rem', opacity: 0.65, marginTop: '0.5rem', lineHeight: 1.6,
                      display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {desc}
                    </p>
                  )}
                  <div style={{ marginTop: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap' }}>
                    <strong style={{ color: ctx.colors.accent, fontSize: '1.05rem' }}>{price(p, ctx)}</strong>
                    {ctx.onAdd && <AddButton p={p} ctx={ctx} onAdd={ctx.onAdd} />}
                  </div>
                </div>
                {img
                  ? <img src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} className="menu-zoomable"
                      onClick={() => { if (needsConfig && ctx.onAdd) ctx.onAdd(p); }}
                      style={{ position: 'absolute', insetInlineEnd: '5%', top: '50%', transform: 'translateY(-50%)',
                        width: '40%', maxWidth: 210, aspectRatio: '4/3', objectFit: 'cover',
                        borderRadius: ctx.tpl.radius, cursor: needsConfig ? 'pointer' : 'default' }} />
                  : <LetterTile name={pName(p, ctx.lang)} ctx={ctx}
                      style={{ position: 'absolute', insetInlineEnd: '5%', top: '50%', transform: 'translateY(-50%)',
                        width: '40%', maxWidth: 210, aspectRatio: '4/3', borderRadius: ctx.tpl.radius, fontSize: '2.6rem' }} />}
              </div>
            );
          })}
        </div>
      </div>
      {n > 1 && <CarouselControls count={n} active={active} onGo={go} ctx={ctx} label={catName} />}
    </div>
  );
}

const MOTIF: Record<string, string> = { classic: 'motif-classic', grid: 'motif-grid', compact: 'motif-compact', hero: 'motif-hero', elegant: 'motif-elegant', chalkboard: 'motif-board', magazine: 'motif-magazine', minimal: 'motif-minimal', 'modern-dark': 'motif-modern-dark', cafe: 'motif-cafe' };

/** Sticky category nav with a liquid glow indicator (the liquid-navbar
 *  reference the user sent): an accent blob stretches and springs behind the
 *  active chip, driven by scroll-spy (IntersectionObserver) and taps.
 *  Position/size move via left/width transitions with an overshoot curve;
 *  prefers-reduced-motion disables the travel, the blob just appears. */
function LiquidCatNav({ categories, colors, lang, preview }: {
  categories: Category[];
  colors: { bg: string; fg: string; card: string; accent: string };
  lang: string;
  preview?: boolean;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState<string | undefined>(categories[0]?.id);
  const [ind, setInd] = useState<{ left: number; width: number } | null>(null);

  // scroll-spy: the category whose section crosses the reading band is active
  useEffect(() => {
    const sections = categories
      .map((c) => document.getElementById(`cat-${c.id}`))
      .filter((s): s is HTMLElement => !!s);
    if (!sections.length) return;
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) setActive(e.target.id.replace(/^cat-/, ''));
      }
    }, { rootMargin: '-64px 0px -65% 0px' });
    sections.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, [categories]);

  // measure the blob behind the active chip (re-runs on language/resize too)
  useEffect(() => {
    const measure = () => {
      const nav = navRef.current;
      if (!nav || !active) return;
      const chip = nav.querySelector<HTMLElement>(`[data-cat="${active}"]`);
      if (!chip) return;
      setInd({ left: chip.offsetLeft, width: chip.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [active, lang]);

  // keep the active chip in view inside the scrollable nav
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !active) return;
    // skip in dashboard template previews and inside the builder's live-preview
    // iframe: scrollIntoView also scrolls the page around us
    if (preview || window.self !== window.top) return;
    const chip = nav.querySelector<HTMLElement>(`[data-cat="${active}"]`);
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chip?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  }, [preview, active]);

  return (
    <nav ref={navRef} className="menu-cat-nav" aria-label="menu categories"
      style={{ background: `color-mix(in srgb, ${colors.bg} 88%, transparent)`,
        backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}>
      {ind && (
        <span className="ob-liquid" aria-hidden style={{
          left: ind.left, width: ind.width,
          background: colors.accent, boxShadow: `0 0 18px 2px ${colors.accent}80`,
        }} />
      )}
      {categories.map((c) => {
        const isActive = c.id === active;
        return (
          <a key={c.id} data-cat={c.id} href={`#cat-${c.id}`}
            className={`menu-cat-chip${isActive ? ' ob-liquid-on' : ''}`}
            onClick={() => setActive(c.id)}
            style={{
              color: isActive ? colors.bg : colors.fg,
              background: isActive ? 'transparent' : colors.card,
              borderColor: isActive ? 'transparent' : colors.accent + '45',
            }}>
            {pickName(c.name, c.nameEn, c.nameFr, lang)}
          </a>
        );
      })}
    </nav>
  );
}

export function MenuRenderer({ data, tpl, colors, lang, preview, strings, table }: {
  data: PublicMenuData;
  tpl: MenuTemplate;
  colors: { bg: string; fg: string; card: string; accent: string };
  /** Dine-in guest who scanned a table code: orders go to that table, no type picker, pay at the cashier. */
  table?: TableCtx | null;
  /** Display language chosen by the customer (?lang=) or the restaurant default. */
  lang?: string;
  /** Non-interactive dashboard thumbnail; carousels auto-advance so owners see motion. */
  preview?: boolean;
  /** Menu/order strings for the active language (server-picked; see lib/i18n/menu-strings). */
  strings?: { lang: string; dict: MenuStrings };
}) {
  const { restaurant, menu } = data;
  if (strings) registerMenuStrings(strings.lang, strings.dict);
  const effectiveLang = lang === 'en' || lang === 'fr' ? lang : lang === 'ar' ? 'ar' : restaurant.locale;
  const isRtl = effectiveLang === 'ar';
  const closed = data.openNow === false;
  const closedLabel = closed
    ? data.nextOpen ? formatNextOpen(data.nextOpen, effectiveLang) : null
    : null;
  const baseCtx: Ctx = { tpl, isRtl, lang: effectiveLang, currency: restaurant.currency, locale: effectiveLang, colors, preview, closed, prepMinutes: restaurant.prepMinutes ?? null };
  const logo = mediaUrl(restaurant.logoUrl);
  const ornate = tpl.header === 'ornate';

  // dish search (header) + sticky topbar visibility (shows once the hero scrolls out)
  const [search, setSearch] = useState('');
  const [barVisible, setBarVisible] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const s = sentinelRef.current;
    if (!s) return;
    const obs = new IntersectionObserver(([e]) => setBarVisible(!e.isIntersecting), { rootMargin: '-1px 0px 0px 0px' });
    obs.observe(s);
    return () => obs.disconnect();
  }, []);
  const q = search.trim().toLowerCase();
  const matches = (p: Product) => !q || [p.name, p.nameEn, p.nameFr, p.description, p.descriptionEn, p.descriptionFr]
    .some((v) => v && v.toLowerCase().includes(q));
  const visCategories = q
    ? menu.categories.map((c) => ({ ...c, products: c.products.filter(matches) })).filter((c) => c.products.length > 0)
    : menu.categories;

  // Tell analytics this menu was opened (or scanned via QR), which products
  // customers tap, and which categories scroll into view. One page-load event
  // plus interaction events; a daily-rotating anonymous visitor key, never an
  // identity. Dashboard previews (preview=true) never send events. Failures
  // are swallowed: analytics must never break the menu.
/** Crawlers, link previewers and headless browsers: they run JS, but they are not a guest. */
const BOT_UA = /bot|crawl|spider|headless|preview|facebookexternalhit|slackbot|whatsapp|telegram/i;

  const reportRef = useRef<(type: string, extra?: Record<string, string>) => void>(() => {});
  reportRef.current = (type, extra) => {
    try {
      const day = new Date().toISOString().slice(0, 10);
      let vk = localStorage.getItem('menusaas_vk') ?? '';
      if (!vk.startsWith(day)) {
        vk = `${day}:${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
        localStorage.setItem('menusaas_vk', vk);
      }
      const deviceType = window.matchMedia('(max-width: 700px)').matches ? 'mobile' : 'desktop';
      void fetch(`${API_URL}/public/menus/${restaurant.slug}/events`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ type, visitorKey: vk, deviceType, ...extra }),
      }).catch(() => {});
    } catch { /* analytics must never break the menu */ }
  };
  useEffect(() => {
    if (preview) return;
    // A crawler or a link previewer is not a guest: it records nothing at all,
    // so it cannot add a visit or a category view either.
    if (BOT_UA.test(navigator.userAgent)) return;
    const type = new URLSearchParams(window.location.search).get('ref') === 'qr' ? 'qr_scan' : 'view';
    // One count per source, per visitor, per day: a refresh, a back navigation
    // or a reopened tab does not count the same source again, but a plain view
    // and a QR scan are different sources, so a guest who opened a link in the
    // morning and scanned the code at the table counts once as each.
    // Crawlers, link previewers and headless browsers run JS but are not
    // guests, so they record nothing; a browser that blocks storage sends
    // nothing either, because there would be no way to keep it from inflating
    // the count.
    const day = new Date().toISOString().slice(0, 10);
    const seenKey = `menusaas_seen_${restaurant.slug}_${day}_${type}`;
    let already = false;
    let storageOk = true;
    try { already = localStorage.getItem(seenKey) !== null; } catch { storageOk = false; }
    if (storageOk && !already) {
      try {
        localStorage.setItem(seenKey, '1');
        reportRef.current(type);
      } catch { /* storage blocked between the two calls: send nothing */ }
    }
    // category views: a category counts when its section scrolls into view
    const seen = new Set<string>();
    const obs = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      const id = e.target.id.replace(/^cat-/, '');
      if (!id || seen.has(id)) return;
      seen.add(id);
      // A category counts once per visitor per day, like the page load.
      const catKey = `menusaas_cat_${restaurant.slug}_${day}_${id}`;
      try {
        if (localStorage.getItem(catKey)) return;
        localStorage.setItem(catKey, '1');
      } catch { return; }
      reportRef.current('category_view', { categoryId: id });
    }), { threshold: 0.25 });
    document.querySelectorAll('[id^="cat-"]').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  return (
    <OrderingLayer slug={restaurant.slug} lang={effectiveLang} currency={restaurant.currency} isRtl={isRtl} colors={colors}
      onlinePayment={restaurant.onlinePayment === true}
      table={table ?? null}
      products={menu.categories.flatMap((c) => c.products)}
      closed={closed} closedLabel={closedLabel ?? undefined}
      delivery={{ prepMinutes: restaurant.prepMinutes ?? null, zones: restaurant.deliveryZones ?? [] }}>
      {(openFor, cartCtl) => {
        const ctx: Ctx = { ...baseCtx, onAdd: (p) => { if (!preview) reportRef.current('product_view', { productId: p.id }); openFor(p); } };
        return (
    <main dir={isRtl ? 'rtl' : 'ltr'} lang={effectiveLang} className={`menu-motif menu-soul ${MOTIF[tpl.id] ?? ''}`} style={{
      background: colors.bg, color: colors.fg, minHeight: '100vh',
      ['--menu-accent' as string]: colors.accent,
    }}>
      <ThemeGlow accent={colors.accent} />
      <div aria-hidden className="menu-soul-art" style={{ color: colors.accent }}>
        <svg className="soul-shape soul-drift-a" style={{ position: 'absolute', insetInlineStart: '6%', top: '16%' }} width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M5 2v7a2 2 0 0 0 2 2 2 2 0 0 0 2-2V2" /><path d="M7 2v20" />
          <path d="M17 2c-2 1.5-3 4-3 7v4h3v9" />
        </svg>
        <svg className="soul-shape soul-drift-c" style={{ position: 'absolute', insetInlineStart: '82%', top: '52%' }} width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8z" />
          <path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16" />
          <path d="M7 4.5c0-1 .8-1 .8-2M11 4.5c0-1 .8-1 .8-2" />
        </svg>
        <svg className="soul-shape soul-drift-b" style={{ position: 'absolute', insetInlineStart: '12%', top: '80%' }} width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 3a14 14 0 0 1 0 18M3.5 9h17M3.5 15h17" />
        </svg>
      </div>
      <div style={{ maxWidth: tpl.layout === 'flavio' ? 980 : 640, margin: '0 auto', padding: '2rem 1rem 4rem' }}>
        <StickyMenuBar ctx={baseCtx} restaurant={restaurant} logo={logo}
          visible={barVisible} cartCtl={preview ? undefined : cartCtl} />
        <div ref={sentinelRef} aria-hidden style={{ height: 1 }} />
        <MenuHeroHeader ctx={baseCtx} restaurant={restaurant} menu={menu} logo={logo}
          ornate={ornate} search={search} setSearch={setSearch} />

        {closed && (
          <div role="status" style={{
            margin: '0 0 1.2rem', padding: '0.85rem 1.1rem', borderRadius: 14,
            background: colors.card, border: `1.5px solid ${colors.accent}55`,
            boxShadow: '0 4px 18px rgba(0,0,0,0.12)', textAlign: 'center',
          }}>
            <p style={{ margin: 0, fontWeight: 800, fontSize: '0.98rem', color: colors.fg }}>
              {translate(effectiveLang, 'menu.closedBanner')}
            </p>
            {closedLabel && (
              <p style={{ margin: '0.3rem 0 0', fontWeight: 800, fontSize: '0.92rem', color: colors.accent }}>
                {closedLabel}
              </p>
            )}
            <p style={{ margin: '0.3rem 0 0', fontSize: '0.82rem', opacity: 0.72 }}>
              {translate(effectiveLang, 'menu.closedBrowse')}
            </p>
          </div>
        )}

        {tpl.layout === 'flavio' && !q && (
          <FlavioBanner ctx={ctx} restaurant={restaurant} menu={menu} firstCatId={visCategories[0]?.id} />
        )}

        {visCategories.length > 1 && tpl.layout === 'flavio' && (
          <FlavioPillNav categories={visCategories} ctx={ctx} />
        )}

        {tpl.layout === 'flavio' && !q && (
          <FlavioRows products={visCategories.flatMap((c) => c.products)} ctx={ctx} prepMinutes={restaurant.prepMinutes ?? null} />
        )}

        {tpl.layout === 'blendy' && !q && (
          <BlendyHero ctx={ctx} restaurantName={pickName(restaurant.name, restaurant.nameEn, restaurant.nameFr, effectiveLang)}
            restaurantLogo={logo}
            products={visCategories.flatMap((c) => c.products.filter((p) => p.isAvailable)).slice(0, 8)} />
        )}

        {visCategories.length > 1 && tpl.layout !== 'flavio' && (
          <LiquidCatNav categories={visCategories} colors={colors} lang={effectiveLang} preview={preview} />
        )}

        {visCategories.map((c) => (
          <section key={c.id} id={`cat-${c.id}`}>
            <CategoryHeader c={c} ctx={ctx} />
            <Items c={c} ctx={ctx} />
          </section>
        ))}

        <footer style={{ textAlign: 'center', fontSize: '0.78rem', opacity: 0.55, marginTop: '2.5rem' }}>
          {translate(effectiveLang === 'fr' ? 'fr' : effectiveLang === 'en' ? 'en' : 'ar', 'menu.poweredBy')}
          <div style={{ marginTop: '0.35rem' }}>
            {translate(effectiveLang === 'fr' ? 'fr' : effectiveLang === 'en' ? 'en' : 'ar', 'menu.copyright').replace('{year}', String(new Date().getFullYear()))}
          </div>
        </footer>
      </div>
    </main>
        );
      }}
    </OrderingLayer>
  );
}
