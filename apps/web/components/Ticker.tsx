/**
 * Ticker — an infinite marquee strip of words separated by spark glyphs.
 * Pure CSS motion (transform-only keyframes in globals.css): the track is the
 * item list rendered twice, translating by exactly half its width. The second
 * copy is aria-hidden so screen readers hear the list once. Pauses on hover
 * and freezes into a static strip under prefers-reduced-motion. Rendered LTR
 * internally so the animation distance math is locale-independent; the words
 * themselves keep the page direction.
 */
export default function Ticker({ items }: { items: string[] }) {
  const row = (hidden: boolean) => (
    <div className="ticker-row" aria-hidden={hidden || undefined}>
      {items.map((w, i) => (
        <span className="ticker-item" key={`${w}-${i}`}>
          <span className="ticker-word">{w}</span>
          <svg className="ticker-spark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10Z" />
          </svg>
        </span>
      ))}
    </div>
  );
  return (
    <div className="ticker" dir="ltr">
      <div className="ticker-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
