'use client';
import { useEffect, useRef, useState } from 'react';
import { mediaUrl } from '../../lib/api';
import { type Product, type Ctx, price, pName, pDesc } from './shared';
import { AddButton } from './ordering';
import { CarouselControls } from './carousel-controls';
import ZoomableImage from './ZoomableImage';

/** The smoothie-hero template: a hero slider of the first dishes, then the list. */

/* ---------------- Blendy (smoothie-hero slider) ----------------
   From the user's Blendy smoothie flavour slider hero spec: one full-bleed
   flat-pastel panel per product - a giant ghost word behind the centred
   product photo, smaller floating photos with pointer parallax, a 970ms
   accent panel-wipe between slides, a nav row of product names with an
   underline on the active one, 2.6s autoplay, swipe, mobile column layout.
   Photos are the owner's own (never hotlinked); they are shown as circular
   tiles since we don't do background cut-outs. Reduced motion: no autoplay,
   no wipe, no parallax. */
export function BlendyHero({ products, ctx, restaurantName, restaurantLogo }: {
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
      style={{ borderRadius: ctx.tpl.radius, background: `color-mix(in srgb, ${ctx.colors.accent} ${pastel(active)}%, var(--white))` }}>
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
