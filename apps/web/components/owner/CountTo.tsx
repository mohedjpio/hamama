'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Tweens a number from its previous value (0 on first show) to `value` and
 * renders it through `format` (so money, Arabic digits etc. stay correct).
 * `delayMs` lets it wait for the dashboard entrance. Shows the final value
 * immediately under prefers-reduced-motion.
 */
export default function CountTo({ value, format, durationMs = 1100, delayMs = 0 }: {
  value: number; format: (n: number) => string; durationMs?: number; delayMs?: number;
}) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  const first = useRef(true);
  const fmt = useRef(format);
  fmt.current = format;

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); from.current = value; return; }
    let raf = 0;
    const start = from.current;
    const wait = first.current ? delayMs : 0;
    first.current = false;
    const timer = setTimeout(() => {
      const t0 = performance.now();
      const tick = (t: number) => {
        const k = Math.min(1, (t - t0) / durationMs);
        const eased = 1 - Math.pow(1 - k, 3);
        const cur = start + (value - start) * eased;
        setShown(cur);
        from.current = cur;
        if (k < 1) raf = requestAnimationFrame(tick); else { setShown(value); from.current = value; }
      };
      raf = requestAnimationFrame(tick);
    }, wait);
    return () => { clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [value, durationMs, delayMs]);

  return <span className="count-to">{format(shown)}</span>;
}
