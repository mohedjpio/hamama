'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Section heading whose words rise in one by one when scrolled into view.
 * Split by WORD, never by letter, so Arabic letter joining is never broken.
 * Plain visible text under reduced motion.
 */
export default function SplitTitle({ text, as: Tag = 'h2', className = '' }: { text: string; as?: 'h2' | 'h3'; className?: string }) {
  const ref = useRef<HTMLElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setOn(true); return; }
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { setOn(true); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const words = text.split(' ');
  return (
    <Tag ref={ref as never} className={`split-title ${on ? 'split-in' : ''} ${className}`} aria-label={text}>
      {words.map((w, i) => (
        <span key={i} aria-hidden="true">
          <span className="split-mask"><span className="split-word" style={{ transitionDelay: `${i * 70}ms` }}>{w}</span></span>{' '}
        </span>
      ))}
    </Tag>
  );
}
