'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Tweens a number from 0 to `value` once when scrolled into view. Respects
 * prefers-reduced-motion (shows the final value immediately). Formats with
 * the page locale so Arabic pages get Arabic-Indic digits.
 */
export default function CountUp({
  value,
  locale,
  durationMs = 900,
  suffix,
}: {
  value: number;
  locale: string;
  durationMs?: number;
  suffix?: string;
}) {
  const intl = locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
  const fmt = (n: number) => new Intl.NumberFormat(intl, { maximumFractionDigits: 0 }).format(n);
  const [display, setDisplay] = useState(() => fmt(0));
  const ref = useRef<HTMLSpanElement>(null);
  const started = useRef(false);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setDisplay(fmt(value)); return; }
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting || started.current) return;
      started.current = true;
      const t0 = performance.now();
      const tick = (t: number) => {
        const k = Math.min(1, (t - t0) / durationMs);
        const eased = 1 - Math.pow(1 - k, 3);
        setDisplay(fmt(Math.round(value * eased)));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      io.disconnect();
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, intl]);

  return <span ref={ref}>{display}{suffix}</span>;
}
