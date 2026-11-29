/**
 * ThemeGlow — ambient light pools derived from the restaurant's own accent
 * color, drifting slowly behind the content. This is the layer that keeps a
 * template background from feeling like flat paper: every theme (and every
 * owner-picked palette) gets a background mixed from its own colors.
 *
 * Technique: huge radial-gradient discs (color-mix of the accent into
 * transparency), transform/opacity-only drift, static under
 * prefers-reduced-motion. No images, no filters, no layout cost.
 */
export default function ThemeGlow({ accent, strength = 1 }: { accent: string; strength?: number }) {
  const pct = (n: number) => Math.round(n * strength);
  return (
    <div aria-hidden className="theme-glow">
      <span className="theme-glow-a" style={{
        background: `radial-gradient(circle, color-mix(in srgb, ${accent} ${pct(38)}%, transparent) 0%, transparent 65%)`,
      }} />
      <span className="theme-glow-b" style={{
        background: `radial-gradient(circle, color-mix(in srgb, ${accent} ${pct(30)}%, transparent) 0%, transparent 60%)`,
      }} />
      <span className="theme-glow-c" style={{
        background: `radial-gradient(circle, color-mix(in srgb, ${accent} ${pct(22)}%, transparent) 0%, transparent 60%)`,
      }} />
    </div>
  );
}
