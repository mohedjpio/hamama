'use client';
import { mediaUrl } from '../../lib/api';
import { type Product, type Ctx, pName, pDesc, price, surfaceStyle, LetterTile, Thumb, Extras } from './shared';
import { AddButton } from './ordering';
import ZoomableImage from './ZoomableImage';

/**
 * One dish, drawn nine ways. Each template picks one of these; nothing here
 * knows about categories, sections or the page around it.
 */

/* ---------------- Layouts ---------------- */

export function ListItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function GridItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function CompactItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function HeroItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function ElegantItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function BoardItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function MagazineItem({ p, ctx, flip }: { p: Product; ctx: Ctx; flip: boolean }) {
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

export function BistroItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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

export function MinimalItem({ p, ctx }: { p: Product; ctx: Ctx }) {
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
