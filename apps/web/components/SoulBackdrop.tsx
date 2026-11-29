'use client';
import { useEffect, useRef } from 'react';

/**
 * SoulBackdrop — the "soul" layer: slow-drifting hand-drawn line illustrations
 * (food / utensils / QR) floating behind a section, with a gentle scroll
 * parallax. Pure SVG + CSS transforms (GPU-friendly), zero layout cost.
 *
 * Motion rules: pauses when the tab is hidden, and collapses to a calm static
 * arrangement under prefers-reduced-motion (the art stays, the drift stops).
 */

const SHAPES: Record<string, { path: string; viewBox?: string }> = {
  fork: { path: 'M7 2v7M11 2v7M7 5.5h4M9 9v13' },
  spoon: { path: 'M9 2c-2.4 0-4 2-4 4.4 0 2 1.1 3.5 2.7 4L7.6 22h2.8l-.1-11.6c1.6-.5 2.7-2 2.7-4C13 4 11.4 2 9 2Z' },
  cup: { path: 'M4 8h10v6a5 5 0 0 1-10 0V8ZM14 9h2a2.5 2.5 0 0 1 0 5h-2M6 4.5c0-1 .8-1 .8-2M10 4.5c0-1 .8-1 .8-2' },
  qr: { path: 'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h-3zM21 15v6M18 21h3' },
  lemon: { path: 'M12 3c5 0 9 4 9 9s-4 9-9 9-9-4-9-9 4-9 9-9ZM12 3c2 2 2 16 0 18M12 3c-2 2-2 16 0 18' },
  chili: { path: 'M6 20c7 1 13-4 13-11 0-2-1-4-2-5l-1 2c-1-1-3-1-4 0M17 4c1-1 2-1 3 0' },
};

type Placement = { shape: keyof typeof SHAPES; top: string; insetInlineStart?: string; insetInlineEnd?: string; size: number; rot: number; anim: 'a' | 'b' | 'c'; opacity: number };

const SETS: Record<string, Placement[]> = {
  hero: [
    { shape: 'fork', top: '6%', insetInlineEnd: '4%', size: 46, rot: -14, anim: 'a', opacity: 0.5 },
    { shape: 'cup', top: '58%', insetInlineStart: '2%', size: 54, rot: 8, anim: 'b', opacity: 0.45 },
    { shape: 'qr', top: '12%', insetInlineStart: '38%', size: 34, rot: 6, anim: 'c', opacity: 0.35 },
    { shape: 'lemon', top: '74%', insetInlineEnd: '10%', size: 40, rot: -6, anim: 'b', opacity: 0.4 },
    { shape: 'chili', top: '34%', insetInlineEnd: '22%', size: 42, rot: 20, anim: 'a', opacity: 0.38 },
  ],
  section: [
    { shape: 'spoon', top: '16%', insetInlineStart: '4%', size: 44, rot: 12, anim: 'b', opacity: 0.4 },
    { shape: 'cup', top: '60%', insetInlineEnd: '5%', size: 50, rot: -10, anim: 'a', opacity: 0.42 },
    { shape: 'lemon', top: '30%', insetInlineEnd: '18%', size: 34, rot: 4, anim: 'c', opacity: 0.32 },
  ],
  auth: [
    { shape: 'fork', top: '10%', insetInlineStart: '12%', size: 52, rot: -12, anim: 'a', opacity: 0.5 },
    { shape: 'cup', top: '40%', insetInlineEnd: '14%', size: 60, rot: 6, anim: 'b', opacity: 0.45 },
    { shape: 'qr', top: '68%', insetInlineStart: '18%', size: 40, rot: 8, anim: 'c', opacity: 0.4 },
    { shape: 'chili', top: '84%', insetInlineEnd: '24%', size: 44, rot: 16, anim: 'a', opacity: 0.4 },
  ],
};

export default function SoulBackdrop({ variant = 'section', parallax = 0 }: { variant?: keyof typeof SETS; parallax?: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!parallax || !ref.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = ref.current;
    let raf = 0;
    const update = () => {
      const r = el.parentElement?.getBoundingClientRect();
      if (r) {
        const progress = (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight;
        el.style.transform = `translateY(${(-progress * parallax).toFixed(1)}px)`;
      }
      raf = 0;
    };
    const onScroll = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [parallax]);

  return (
    <div ref={ref} aria-hidden="true" className="soul-backdrop">
      {SETS[variant].map((p, i) => {
        const s = SHAPES[p.shape];
        return (
          <svg
            key={i}
            viewBox={s.viewBox ?? '0 0 24 24'}
            className={`soul-shape soul-drift-${p.anim}`}
            style={{
              top: p.top,
              insetInlineStart: p.insetInlineStart,
              insetInlineEnd: p.insetInlineEnd,
              width: p.size,
              height: p.size,
              opacity: p.opacity,
              ['--rot' as string]: `${p.rot}deg`,
            }}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={s.path} />
          </svg>
        );
      })}
    </div>
  );
}
