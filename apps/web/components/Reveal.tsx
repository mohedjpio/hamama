'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Reveal-on-scroll wrapper, in the spirit of reactbits' animated containers
 * but built for this codebase: children start translated + faded and settle
 * into place the first time they scroll into view. Pure transform/opacity
 * (GPU-only), one IntersectionObserver per block, and under
 * prefers-reduced-motion everything is simply visible from the start.
 */
export default function Reveal({
  children,
  delay = 0,
  className = '',
  as: Tag = 'div',
}: {
  children: ReactNode;
  /** stagger offset in ms */
  delay?: number;
  className?: string;
  as?: 'div' | 'section' | 'span';
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -40px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <Tag
      ref={ref as never}
      className={`reveal ${visible ? 'reveal-in' : ''} ${className}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </Tag>
  );
}
