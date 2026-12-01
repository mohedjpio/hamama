'use client';
import { useEffect, useRef } from 'react';

/** Decorative floating food chips around the hero. CSS bobbing plus a small scroll parallax per chip. */
const ICONS = [
  'M6 3v8a3 3 0 006 0V3M9 3v18M17 3c-2 2-2 6 0 8v10', // fork + knife
  'M5 9h12v6a5 5 0 01-5 5h-2a5 5 0 01-5-5zM17 10h2a2 2 0 010 4h-2M8 3c0 2 2 2 2 4M12 3c0 2 2 2 2 4', // cup
  'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM20 17v3h-3', // qr
  'M12 21c-5-3-8-7-8-11a8 8 0 0116 0c0 4-3 8-8 11zM12 7v6M9 10h6', // pin
  'M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8z', // star
];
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
      {ICONS.map((d, i) => (
        <span key={i} className={`float-chip fc-${i + 1}`}><span className="float-chip-in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg></span></span>
      ))}
    </div>
  );
}
