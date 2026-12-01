'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Spotlight — a soft radial glow that follows the pointer across a card, in
 * the spirit of reactbits' spotlight cards. The glow itself is one
 * radial-gradient layer positioned by two CSS variables; this component only
 * updates the variables (no state, no re-render). Skipped entirely for touch
 * (pointer: coarse) and prefers-reduced-motion.
 */
export default function Spotlight({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--spot-x', `${(e.clientX - r.left).toFixed(1)}px`);
        el.style.setProperty('--spot-y', `${(e.clientY - r.top).toFixed(1)}px`);
        el.classList.add('spot-live');
        raf = 0;
      });
    };
    const leave = () => el.classList.remove('spot-live');
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, []);

  return (
    <div ref={ref} className={`spotlight ${className}`}>
      {children}
    </div>
  );
}
