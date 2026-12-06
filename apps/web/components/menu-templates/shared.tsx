'use client';
import { formatPrice } from '../../lib/format';
import { mediaUrl } from '../../lib/api';
import type { MenuTemplate } from '../../lib/templates';
import { menuT as translate } from '../../lib/i18n/menu-strings';
import ZoomableImage from './ZoomableImage';

/**
 * What every menu template shares: the payload's shape, the context object the
 * renderers pass around, the name/price helpers that decide which translation
 * a guest sees, and the two tiles a dish falls back to when it has no photo.
 */

export interface PublicMenuData {
  openNow: boolean;
  /** Restaurant-local civil time of the next opening; null when open, always-open, or no open day this week. */
  nextOpen: { localDate: string; localTime: string; today: string } | null;
  restaurant: {
    name: string; nameEn?: string | null; nameFr?: string | null;
    description?: string | null; descriptionEn?: string | null; descriptionFr?: string | null;
    slug: string; currency: string; locale: string; logoUrl: string | null;
    /** Shown to customers only as structured data (telephone), never printed on the menu. */
    phone?: string | null;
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

export type Product = PublicMenuData['menu']['categories'][number]['products'][number];
export type Category = PublicMenuData['menu']['categories'][number];

export interface Ctx {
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
export function pName(p: Product, lang: string) {
  if (lang === 'fr') return p.nameFr ?? p.nameEn ?? p.name;
  return lang === 'ar' ? p.name : p.nameEn ?? p.name;
}
export function pDesc(p: Product, lang: string): string | null {
  if (lang === 'fr') return p.descriptionFr ?? p.descriptionEn ?? null;
  if (lang === 'ar') return p.description;
  return p.descriptionEn ?? null;
}
export function cName(c: Category, lang: string) {
  if (lang === 'fr') return c.nameFr ?? c.nameEn ?? c.name;
  return lang === 'ar' ? c.name : c.nameEn ?? c.name;
}
export function vName(v: { name: string; nameEn: string | null; nameFr?: string | null }, lang: string) {
  if (lang === 'fr') return v.nameFr ?? v.nameEn ?? v.name;
  return lang === 'ar' ? v.name : v.nameEn ?? v.name;
}
export function gName(g: { name: string; nameEn?: string | null; nameFr?: string | null }, lang: string) {
  if (lang === 'fr') return g.nameFr ?? g.nameEn ?? g.name;
  return lang === 'ar' ? g.name : g.nameEn ?? g.name;
}
export function oName(o: { name: string; nameEn?: string | null; nameFr?: string | null }, lang: string) {
  if (lang === 'fr') return o.nameFr ?? o.nameEn ?? o.name;
  return lang === 'ar' ? o.name : o.nameEn ?? o.name;
}
export function pickName(base: string, en: string | null | undefined, fr: string | null | undefined, lang: string) {
  if (lang === 'fr') return fr ?? en ?? base;
  return lang === 'ar' ? base : en ?? base;
}
export function pickDesc(base: string | null | undefined, en: string | null | undefined, fr: string | null | undefined, lang: string): string | null {
  if (lang === 'fr') return fr ?? en ?? null;
  if (lang === 'ar') return base ?? null;
  return en ?? null;
}

export function price(p: Product, ctx: Ctx) {
  return formatPrice(p.basePrice, ctx.currency, ctx.locale);
}

export function surfaceStyle(ctx: Ctx): React.CSSProperties {
  const { surface, colors, radius } = { surface: ctx.tpl.surface, colors: ctx.colors, radius: ctx.tpl.radius };
  const base: React.CSSProperties = { background: colors.card, borderRadius: radius };
  if (surface === 'shadow') return { ...base, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' };
  if (surface === 'bordered') return { ...base, border: `1.5px solid ${ctx.colors.accent}33` };
  if (surface === 'flat') return base;
  return {}; // none
}

/** Placeholder tile when a photo-led layout has no photo: initial on tint. */
export function LetterTile({ name, ctx, style }: { name: string; ctx: Ctx; style?: React.CSSProperties }) {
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

export function Thumb({ p, ctx, size }: { p: Product; ctx: Ctx; size: number }) {
  const img = mediaUrl(p.images[0]?.url);
  if (!img) return <LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: size, height: size, borderRadius: Math.min(12, size / 5) }} />;
  return (
    <ZoomableImage src={img} alt={p.images[0].altText ?? pName(p, ctx.lang)} width={size} height={size}
      style={{ borderRadius: Math.min(12, size / 5), objectFit: 'cover', flexShrink: 0 }}
      fallback={<LetterTile name={pName(p, ctx.lang)} ctx={ctx} style={{ width: size, height: size, borderRadius: Math.min(12, size / 5) }} />} />
  );
}

export function Extras({ p, ctx }: { p: Product; ctx: Ctx }) {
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
