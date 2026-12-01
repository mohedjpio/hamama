'use client';
import { useEffect, useState } from 'react';

/**
 * Opening splash for the owner dashboard: dark warm radial backdrop, the
 * brand mark scales in with a pulse ring, a progress line draws, then the
 * whole layer blurs and fades away to reveal the staggered dashboard.
 * Plays once per browser session, never under reduced motion, and never
 * blocks pointer input.
 */
export const SPLASH_KEY = 'menusaas_splash_seen';
export function shouldSplash(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try { return !sessionStorage.getItem(SPLASH_KEY); } catch { return false; }
}

export default function DashSplash({ brand, icon }: { brand: string; icon: React.ReactNode }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    try { sessionStorage.setItem(SPLASH_KEY, '1'); } catch { /* private mode */ }
    const id = setTimeout(() => setGone(true), 1700);
    return () => clearTimeout(id);
  }, []);
  if (gone) return null;
  return (
    <div className="dsplash" aria-hidden="true">
      <div className="dsplash-inner">
        <span className="dsplash-ring" />
        <span className="dsplash-logo">{icon}</span>
        <span className="dsplash-brand">{brand}</span>
        <span className="dsplash-line"><i /></span>
      </div>
    </div>
  );
}
