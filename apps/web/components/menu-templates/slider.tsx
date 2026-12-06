'use client';
import { useEffect, useRef, useState } from 'react';
import { mediaUrl } from '../../lib/api';
import { type Category, type Ctx, pName, pDesc, price, pickName, LetterTile } from './shared';
import { AddButton } from './ordering';
import { CarouselControls } from './carousel-controls';
import ZoomableImage from './ZoomableImage';

/** The full-bleed slider template: one dish fills the width, swipe or tap through. */

/* ---------------- Slider (full-bleed product slider) ----------------
   From the user's Slider Layout recording: one product per slide - giant
   name, small description, sharp photo on the side, and the adjacent
   products' photos peeking in BLURRED at the corners. Slides sit on a
   track that slides with a smooth transform; arrows, dots and drags
   navigate. Slide panels tint from the template accent (color system,
   not the recording's per-slide colors). Reduced-motion = instant. */
export function SliderCategory({ c, ctx }: { c: Category; ctx: Ctx }) {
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
