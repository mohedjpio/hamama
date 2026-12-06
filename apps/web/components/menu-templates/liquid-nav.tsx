'use client';
import { useEffect, useRef, useState } from 'react';
import { type Category, pickName } from './shared';

/**
 * The category navigation that every template except the photo-card one uses:
 * a pill per category that follows the scroll and jumps on tap.
 */

export function LiquidCatNav({ categories, colors, lang, preview }: {
  categories: Category[];
  colors: { bg: string; fg: string; card: string; accent: string };
  lang: string;
  preview?: boolean;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState<string | undefined>(categories[0]?.id);
  const [ind, setInd] = useState<{ left: number; width: number } | null>(null);

  // scroll-spy: the category whose section crosses the reading band is active
  useEffect(() => {
    const sections = categories
      .map((c) => document.getElementById(`cat-${c.id}`))
      .filter((s): s is HTMLElement => !!s);
    if (!sections.length) return;
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) setActive(e.target.id.replace(/^cat-/, ''));
      }
    }, { rootMargin: '-64px 0px -65% 0px' });
    sections.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, [categories]);

  // measure the blob behind the active chip (re-runs on language/resize too)
  useEffect(() => {
    const measure = () => {
      const nav = navRef.current;
      if (!nav || !active) return;
      const chip = nav.querySelector<HTMLElement>(`[data-cat="${active}"]`);
      if (!chip) return;
      setInd({ left: chip.offsetLeft, width: chip.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [active, lang]);

  // keep the active chip in view inside the scrollable nav
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || !active) return;
    // skip in dashboard template previews and inside the builder's live-preview
    // iframe: scrollIntoView also scrolls the page around us
    if (preview || window.self !== window.top) return;
    const chip = nav.querySelector<HTMLElement>(`[data-cat="${active}"]`);
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chip?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  }, [preview, active]);

  return (
    <nav ref={navRef} className="menu-cat-nav" aria-label="menu categories"
      style={{ background: `color-mix(in srgb, ${colors.bg} 88%, transparent)`,
        backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}>
      {ind && (
        <span className="ob-liquid" aria-hidden style={{
          left: ind.left, width: ind.width,
          background: colors.accent, boxShadow: `0 0 18px 2px ${colors.accent}80`,
        }} />
      )}
      {categories.map((c) => {
        const isActive = c.id === active;
        return (
          <a key={c.id} data-cat={c.id} href={`#cat-${c.id}`}
            className={`menu-cat-chip${isActive ? ' ob-liquid-on' : ''}`}
            onClick={() => setActive(c.id)}
            style={{
              color: isActive ? colors.bg : colors.fg,
              background: isActive ? 'transparent' : colors.card,
              borderColor: isActive ? 'transparent' : colors.accent + '45',
            }}>
            {pickName(c.name, c.nameEn, c.nameFr, lang)}
          </a>
        );
      })}
    </nav>
  );
}
