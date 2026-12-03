'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function ZoomableImage({ src, alt, style, width, height, fallback }: {
  src: string; alt: string; style?: React.CSSProperties; width?: number; height?: number;
  /** Rendered instead of the img when it fails to load (dead URL, deleted upload). */
  fallback?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // An SSR'd image that 404s before hydration never fires onError for the
  // handler React attaches later — catch it by checking the finished load.
  useEffect(() => {
    const el = ref.current;
    if (el && el.complete && el.naturalWidth === 0) setBroken(true);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);
  return (
    <>
      {broken && fallback ? fallback : (
      <img ref={ref} src={src} alt={alt} width={width} height={height} className="menu-zoomable"
        style={{ ...style, cursor: 'zoom-in' }}
        onError={() => setBroken(true)}
        onClick={() => setOpen(true)} />
      )}
      {open && createPortal(
        <div className="menu-lightbox" role="dialog" aria-modal="true" aria-label={alt} onClick={() => setOpen(false)}>
          <img src={src} alt={alt} />
        </div>,
        document.body,
      )}
    </>
  );
}
