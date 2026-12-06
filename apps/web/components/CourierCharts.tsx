'use client';

import { mediaUrl } from '../lib/api';

/**
 * Small charts for the couriers page. No chart library: plain divs that follow
 * the page direction, so the bars grow from the inline start in Arabic too.
 */

const PALETTE = ['var(--accent)', 'var(--gold-2)', 'var(--success)', 'var(--slate)', 'var(--brown)'];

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
        background: 'var(--black-10)', boxShadow: 'inset 0 0 0 1px var(--black-08)',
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
          <div style={{ background: 'var(--black-10)', borderRadius: 999, height: 10, overflow: 'hidden' }}>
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
          <div style={{ background: 'var(--black-10)', borderRadius: 999, height: 8, overflow: 'hidden' }}>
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

/** A courier's face, or his initial when he has not uploaded one. */
export function CourierAvatar({ name, photoUrl, size = 44 }: { name: string; photoUrl?: string | null; size?: number }) {
  const initial = (name || '?').trim().charAt(0);
  if (photoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={mediaUrl(photoUrl) ?? undefined}
        alt={name}
        width={size}
        height={size}
        style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flex: '0 0 auto', background: 'var(--accent-soft)' }}
      />
    );
  }
  return (
    <span
      aria-hidden
      style={{
        width: size, height: size, borderRadius: '50%', flex: '0 0 auto',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: 'linear-gradient(140deg, var(--accent), var(--accent-strong))',
        color: 'var(--white)', fontWeight: 800, fontSize: size * 0.42,
      }}
    >{initial}</span>
  );
}

/** The day's money as a ring, with the total in the middle. */
export function Donut({ segments, total, format, label }: {
  segments: { label: string; value: number; color?: string }[];
  total: number;
  format: (n: number) => string;
  label: string;
}) {
  const shown = segments.filter((s) => s.value > 0);
  const sum = total > 0 ? total : shown.reduce((n, s) => n + s.value, 0);
  const R = 54;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', flexWrap: 'wrap' }}>
      <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label={label} style={{ flex: '0 0 auto' }}>
        <circle cx="66" cy="66" r={R} fill="none" stroke="var(--black-10)" strokeWidth="16" />
        {shown.map((s, i) => {
          const len = sum > 0 ? (s.value / sum) * C : 0;
          const dash = `${len} ${C - len}`;
          const el = (
            <circle
              key={s.label}
              cx="66" cy="66" r={R} fill="none"
              stroke={s.color ?? PALETTE[i % PALETTE.length]}
              strokeWidth="16" strokeLinecap="butt"
              strokeDasharray={dash} strokeDashoffset={-offset}
              transform="rotate(-90 66 66)"
            />
          );
          offset += len;
          return el;
        })}
        <text x="66" y="63" textAnchor="middle" fontSize="17" fontWeight="800" fill="var(--ink)">{format(sum)}</text>
        <text x="66" y="81" textAnchor="middle" fontSize="9.5" fill="var(--muted)">{label}</text>
      </svg>
      <div style={{ display: 'grid', gap: '0.4rem' }}>
        {shown.length === 0 && <span className="muted small">—</span>}
        {shown.map((s, i) => (
          <span key={s.label} className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <i style={{ width: 9, height: 9, borderRadius: 3, background: s.color ?? PALETTE[i % PALETTE.length], display: 'inline-block' }} />
            {s.label} <strong>{format(s.value)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
