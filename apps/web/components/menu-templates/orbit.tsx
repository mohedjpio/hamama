'use client';
import { useEffect, useRef, useState } from 'react';
import { mediaUrl } from '../../lib/api';
import { type Category, type Ctx, pName, pDesc, price, pickName, LetterTile } from './shared';
import { AddButton } from './ordering';
import { CarouselControls } from './carousel-controls';
import ZoomableImage from './ZoomableImage';

/**
 * The circular 3D template: dishes sit on a ring, the front card sharp and the
 * side ones tilted back, with arrows, dots and drags to rotate it.
 */

/* ---------------- Orbit (Circular3D ring) ----------------
   From the user's Circular3D recording: products sit on a 3D ring - front
   card sharp with an accent glow, side cards recede tilted and dimmed;
   dots track the front product; arrows, dots, side-card taps and drags
   rotate the ring; it auto-rotates while in view and pauses after any
   interaction. Transform/opacity only; reduced-motion = instant switch,
   no auto-rotate. Colors come from the template/owner palette. */

export function OrbitCategory({ c, ctx }: { c: Category; ctx: Ctx }) {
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
