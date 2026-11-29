'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export default function ZoomableImage({ src, alt, style, width, height }: {
  src: string; alt: string; style?: React.CSSProperties; width?: number; height?: number;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);
  return (
    <>
      <img src={src} alt={alt} width={width} height={height} className="menu-zoomable"
        style={{ ...style, cursor: 'zoom-in' }}
        onClick={() => setOpen(true)} />
      {open && createPortal(
        <div className="menu-lightbox" role="dialog" aria-modal="true" aria-label={alt} onClick={() => setOpen(false)}>
          <img src={src} alt={alt} />
        </div>,
        document.body,
      )}
    </>
  );
}
