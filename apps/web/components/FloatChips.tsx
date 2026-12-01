'use client';
import { useEffect, useRef } from 'react';

/** Decorative floating food chips around the hero. CSS bobbing plus a small scroll parallax per chip. */
const CHIPS = ['🍋', '🌿', '🍅', '🥙', '🧆', '☕'];
export default function FloatChips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const update = () => { raf = 0; el.style.setProperty('--sy', String(Math.min(window.scrollY, 900))); };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return (
    <div className="float-chips" ref={ref} aria-hidden="true">
      {CHIPS.map((c, i) => (
        <span key={i} className={`float-chip fc-${i + 1}`}><span className="float-chip-in">{c}</span></span>
      ))}
    </div>
  );
}
