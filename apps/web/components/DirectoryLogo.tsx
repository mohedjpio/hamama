'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * The first Arabic letter of the name. A card without a logo still has to read
 * as that restaurant, and this is an Arabic-first page: the Latin name is never
 * used for the initial, even when the restaurant has one.
 */
export function arabicInitial(name: string): string {
  const clean = name.trim();
  for (const ch of clean) {
    if (/[\u0621-\u064A]/.test(ch)) return ch;
  }
  return clean.charAt(0);
}

/**
 * A restaurant logo, or its letter when there is no file or the file will not
 * load. The load failure matters: a logoUrl can point at a file that was moved
 * or deleted, and a broken <img> would leave an empty circle.
 */
export default function DirectoryLogo({ src, name, eager }: { src: string | null; name: string; eager: boolean }) {
  const [broken, setBroken] = useState(false);
  const img = useRef<HTMLImageElement | null>(null);
  // A file that fails before hydration never fires onError, so the server's
  // <img> would stay a broken icon. Check once on mount as well.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setBroken(true);
  }, [src]);
  if (!src || broken) {
    return <span className="dir-logo-fallback" aria-hidden="true">{arabicInitial(name)}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={img} src={src} alt={name} loading={eager ? 'eager' : 'lazy'} decoding="async" width={72} height={72} onError={() => setBroken(true)} />
  );
}
