/**
 * Hamama brand pieces.
 *
 * The artwork is the approved mark: a gold cloche over the first "a" of the
 * wordmark, gold feather wings on the final "a", and the winged "a" as the
 * standalone icon. All of it ships as outlined SVG in /public/brand, so the
 * letterforms do not depend on a webfont loading.
 */

type Size = { size?: number; className?: string };

/** The icon: cream "Ha" with the gold cloche, on a terracotta card. */
export function BrandMark({ size = 30, className }: Size) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/mark.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={className}
      draggable={false}
    />
  );
}

/**
 * The loader: the winged "a" flapping in place. Animated by CSS inside the
 * SVG (no library, no JS); it freezes into the static pose when the system
 * asks for reduced motion.
 */
export function HamamaLoader({ size = 20, className }: Size) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/loader-mark.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={className ? `hamama-loader ${className}` : 'hamama-loader'}
      draggable={false}
    />
  );
}

/**
 * The full loader: the last "a" lifts off "Hamam", flaps, and settles back.
 * For page-level loading states where there is room for the word.
 */
export function HamamaWordLoader({ width = 200, className }: { width?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/loader-word.svg"
      width={width}
      style={{ width: `min(${width}px, 78vw)`, height: 'auto' }}
      alt=""
      aria-hidden="true"
      className={className ? `hamama-loader ${className}` : 'hamama-loader'}
      draggable={false}
    />
  );
}

/**
 * Page loading state: the logo shows, the winged "a" lifts off it, travels
 * below and keeps flapping there while the page loads.
 */
export function HamamaFlyLoader({ width = 340 }: { width?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/loader-fly.svg"
      width={width}
      style={{ width: `min(${width}px, 88vw)`, height: 'auto' }}
      alt=""
      aria-hidden="true"
      className="hamama-loader"
      draggable={false}
    />
  );
}
