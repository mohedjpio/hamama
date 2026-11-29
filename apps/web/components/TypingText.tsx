'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Typewriter that cycles through phrases. Grapheme-cluster safe
 * (Intl.Segmenter): Arabic letters are appended whole, so shaping and
 * ligatures re-form naturally on every frame instead of breaking.
 *
 * No layout shift: the first phrase must be the longest one; after mount the
 * container's height is locked to the initial render. With
 * prefers-reduced-motion the first phrase is shown statically and nothing
 * ever animates.
 */
export default function TypingText({
  phrases,
  locale,
  className,
  typingMs = 70,
  deletingMs = 32,
  pauseMs = 2000,
  caret = true,
}: {
  phrases: string[];
  locale: string;
  className?: string;
  typingMs?: number;
  deletingMs?: number;
  pauseMs?: number;
  caret?: boolean;
}) {
  const [text, setText] = useState(phrases[0] ?? '');
  const [animated, setAnimated] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || phrases.length < 2) return;

    // Lock the box to the initial (longest) phrase's height so deleting and
    // retyping never move the rest of the page.
    const el = ref.current;
    if (el) el.style.minHeight = `${el.offsetHeight}px`;

    setAnimated(true);
    const segmenter = new Intl.Segmenter(locale, { granularity: 'grapheme' });
    const clusters = phrases.map((p) => [...segmenter.segment(p)].map((s) => s.segment));

    let phrase = 0;
    let len = clusters[0].length;
    let phase: 'pausing' | 'deleting' | 'typing' = 'pausing';

    const later = (fn: () => void, ms: number) => {
      timers.current.push(setTimeout(fn, ms));
    };

    const step = () => {
      if (phase === 'pausing') {
        // move to the next phrase and start deleting
        phrase = (phrase + 1) % phrases.length;
        phase = 'deleting';
        later(step, pauseMs);
        return;
      }
      if (phase === 'deleting') {
        len -= 1;
        const prev = clusters[(phrase + phrases.length - 1) % phrases.length];
        setText(prev.slice(0, len).join(''));
        if (len === 0) {
          phase = 'typing';
          later(step, 350);
        } else {
          later(step, deletingMs);
        }
        return;
      }
      // typing
      len += 1;
      setText(clusters[phrase].slice(0, len).join(''));
      if (len >= clusters[phrase].length) {
        phase = 'pausing';
        later(step, pauseMs);
      } else {
        later(step, typingMs);
      }
    };
    later(step, pauseMs);
    return () => { timers.current.forEach(clearTimeout); timers.current = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phrases.join(''), locale]);

  return (
    <span ref={ref} className={className} style={{ display: 'inline-block' }}>
      <span>{text}</span>
      {caret && animated && <span className="typing-caret" aria-hidden="true" />}
    </span>
  );
}
