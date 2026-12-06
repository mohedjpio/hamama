'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Renders a number through `format` (so money, Arabic digits etc. stay correct)
 * and tweens it when it changes.
 *
 * The first paint shows the real value, not zero: this component renders inside
 * server-rendered pages, and a KPI that says ٠ when the answer is ٤٧ is showing
 * a wrong number, however briefly. The count-up runs on later updates, where it
 * is a transition between two real numbers. Reduced motion skips it entirely.
 */
export default function CountTo({ value, format, durationMs = 1100 }: {
  value: number; format: (n: number) => string; durationMs?: number; delayMs?: number;
}) {
  const [shown, setShown] = useState(value);
  const prev = useRef(value);
  const fmt = useRef(format);
  fmt.current = format;

  useEffect(() => {
    const from = prev.current;
    if (from === value) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      prev.current = value;
      setShown(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / durationMs);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(from + (value - from) * eased);
      if (k < 1) raf = requestAnimationFrame(tick);
      else { setShown(value); prev.current = value; }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs]);

  return <span className="count-to">{fmt.current(shown)}</span>;
}
