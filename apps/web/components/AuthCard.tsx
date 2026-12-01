'use client';
import { Icon } from './AuthStage';

/**
 * Single-purpose glass card on the same stage as login/register (forgot,
 * reset and verify-email pages). A terracotta band with an icon badge sits on
 * top; the content rises in under it. Own-built, reuses the auth stage CSS.
 */
export default function AuthCard({ icon, title, lead, children, state }: {
  icon: string; title: string; lead?: string; children: React.ReactNode; state?: 'ok' | 'fail' | 'busy';
}) {
  return (
    <div className="auth-stage">
      <div className="auth-shapes" aria-hidden="true">
        <i className="as-1" /><i className="as-2" /><i className="as-3" /><i className="as-4" />
      </div>
      <div className="af-card af-solo" data-state={state}
        style={{ backdropFilter: 'blur(18px) saturate(1.3)', WebkitBackdropFilter: 'blur(18px) saturate(1.3)' }}>
        <span className="af-sheen" aria-hidden="true" />
        <div className="af-solo-band" aria-hidden="true">
          <div className="af-panel-glow" />
          <span className={'af-solo-badge' + (state === 'busy' ? ' spin' : '')}><Icon d={icon} /></span>
        </div>
        <div className="af-solo-body">
          <h1 className="af-title">{title}</h1>
          {lead && <p className="af-hint">{lead}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}
