'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Live-menu demo inside the home hero mock: types a dish name letter by
 * letter (grapheme-safe for Arabic), shows its price when complete, holds,
 * then moves to the next dish. Static first dish under
 * prefers-reduced-motion.
 */
export default function DishTyper({
  items,
  priceClass,
  locale,
}: {
  items: Array<{ name: string; price: string }>;
  priceClass?: string;
  locale: string;
}) {
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState(items[0]?.name ?? '');
  const [done, setDone] = useState(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || items.length < 2) return;
    const segmenter = new Intl.Segmenter(locale, { granularity: 'grapheme' });

    const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };

    const typeDish = (i: number) => {
      const clusters = [...segmenter.segment(items[i].name)].map((s) => s.segment);
      setIndex(i);
      setDone(false);
      setTyped('');
      let k = 0;
      const tick = () => {
        k += 1;
        setTyped(clusters.slice(0, k).join(''));
        if (k < clusters.length) later(tick, 85);
        else {
          setDone(true);
          later(() => typeDish((i + 1) % items.length), 2600);
        }
      };
      later(tick, 450);
    };
    later(() => { setIndex(0); typeDish(0); }, 2400);
    return () => { timers.current.forEach(clearTimeout); timers.current = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => i.name).join('|'), locale]);

  return (
    <>
      <span style={{ minWidth: '6ch' }}>
        {typed}
        {!done && <span className="typing-caret" aria-hidden="true" />}
      </span>
      <span className="menu-mock-dots" aria-hidden="true" />
      <span className={priceClass}>{items[index]?.price}</span>
    </>
  );
}
