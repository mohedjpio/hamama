'use client';
import type { Ctx } from './shared';

/** The prev/next arrows and the dots that both carousel templates share. */

/** Shared prev/dots/next row for the carousel templates (orbit + slider). */
export function CarouselControls({ count, active, onGo, ctx, label }: {
  count: number; active: number; onGo: (i: number) => void; ctx: Ctx; label: string;
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.7rem', marginTop: '0.5rem' }}>
      <button type="button" className="ob-orbit-arrow" aria-label="previous product"
        onClick={() => onGo(active - 1)} disabled={active === 0}
        style={{ background: 'none', border: `1.5px solid ${ctx.colors.accent}55`, color: ctx.colors.fg,
          borderRadius: 999, width: 30, height: 30, cursor: 'pointer', fontSize: '1rem', lineHeight: 1,
          opacity: active === 0 ? 0.35 : 1 }}>
        {ctx.isRtl ? '›' : '‹'}
      </button>
      <div style={{ display: 'flex', gap: 6 }}>
        {Array.from({ length: count }, (_, i) => (
          <button key={i} type="button" className="ob-orbit-dot" aria-label={`${label} ${i + 1}`}
            onClick={() => onGo(i)}
            style={{ width: i === active ? '1.35rem' : '0.5rem', height: '0.5rem', borderRadius: 999,
              border: 'none', cursor: 'pointer', padding: 0,
              background: i === active ? ctx.colors.accent : `${ctx.colors.fg}33` }} />
        ))}
      </div>
      <button type="button" className="ob-orbit-arrow" aria-label="next product"
        onClick={() => onGo(active + 1)} disabled={active === count - 1}
        style={{ background: 'none', border: `1.5px solid ${ctx.colors.accent}55`, color: ctx.colors.fg,
          borderRadius: 999, width: 30, height: 30, cursor: 'pointer', fontSize: '1rem', lineHeight: 1,
          opacity: active === count - 1 ? 0.35 : 1 }}>
        {ctx.isRtl ? '‹' : '›'}
      </button>
    </div>
  );
}
