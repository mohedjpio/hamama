'use client';

/**
 * Small charts for the couriers page. No chart library: plain divs that follow
 * the page direction, so the bars grow from the inline start in Arabic too.
 */

const PALETTE = ['var(--accent)', 'var(--accent-strong)', '#8a6d3b', 'var(--success)', '#6b7f8a'];

export function MethodSplit({ segments, total, format }: {
  segments: { label: string; value: number; color?: string }[];
  total: number;
  format: (n: number) => string;
}) {
  const sum = total > 0 ? total : segments.reduce((n, s) => n + s.value, 0);
  const shown = segments.filter((s) => s.value > 0);
  return (
    <div>
      <div style={{
        display: 'flex', height: 22, borderRadius: 999, overflow: 'hidden',
        background: '#00000010', boxShadow: 'inset 0 0 0 1px #00000008',
      }}>
        {shown.map((s, i) => (
          <div
            key={s.label}
            title={`${s.label}: ${format(s.value)}`}
            style={{
              width: `${sum > 0 ? (s.value / sum) * 100 : 0}%`,
              background: s.color ?? PALETTE[i % PALETTE.length],
            }}
          />
        ))}
      </div>
      <div style={{ display: 'flex', gap: '0.9rem', flexWrap: 'wrap', marginTop: '0.55rem' }}>
        {shown.map((s, i) => (
          <span key={s.label} className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <i style={{
              width: 10, height: 10, borderRadius: 3, display: 'inline-block',
              background: s.color ?? PALETTE[i % PALETTE.length],
            }} />
            {s.label} <strong>{format(s.value)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

export function RankedBars({ items, format }: {
  items: { label: string; value: number }[];
  format: (n: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      {items.map((i) => (
        <div key={i.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(84px, 1.1fr) 1.6fr auto', gap: '0.55rem', alignItems: 'center' }}>
          <span className="small" style={{ overflowWrap: 'anywhere', lineHeight: 1.25 }}>{i.label}</span>
          <div style={{ background: '#00000010', borderRadius: 999, height: 10, overflow: 'hidden' }}>
            <div style={{
              width: `${(i.value / max) * 100}%`, height: '100%',
              background: 'var(--accent)', borderRadius: 999,
            }} />
          </div>
          <strong className="small" style={{ fontVariantNumeric: 'tabular-nums' }}>{format(i.value)}</strong>
        </div>
      ))}
    </div>
  );
}

/** Three timings side by side, each scaled to the slowest of them. */
export function MiniBars({ items, format }: {
  items: { label: string; value: number | null }[];
  format: (n: number | null) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value ?? 0));
  return (
    <div style={{ display: 'grid', gap: '0.4rem' }}>
      {items.map((i) => (
        <div key={i.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 1fr) 1.6fr auto', gap: '0.5rem', alignItems: 'center' }}>
          <span className="muted small">{i.label}</span>
          <div style={{ background: '#00000010', borderRadius: 999, height: 8, overflow: 'hidden' }}>
            <div style={{
              width: `${i.value === null ? 0 : (i.value / max) * 100}%`, height: '100%',
              background: i.value === null ? 'transparent' : 'var(--accent-strong)', borderRadius: 999,
            }} />
          </div>
          <span className="small" style={{ fontVariantNumeric: 'tabular-nums' }}>{format(i.value)}</span>
        </div>
      ))}
    </div>
  );
}
