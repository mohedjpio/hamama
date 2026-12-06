'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../I18n';

/**
 * Manager only: is an order edit password set? The API only lets a manager read
 * that, so a cashier gets null (unknown) and learns it from the 409 on submit.
 */
export function useEditPasswordSet(restaurantId: string, role: string | null, token: () => string): boolean | null {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  useEffect(() => {
    if (role !== 'MANAGER') return;
    apiFetch<{ isSet: boolean }>(`/restaurants/${restaurantId}/order-edit-password`, { token: token() })
      .then((r) => setIsSet(!!r?.isSet)).catch(() => setIsSet(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, role]);
  return isSet;
}

/** Shown instead of the password field when the restaurant has no edit password yet. */
export function NoEditPassword({ restaurantId, role }: { restaurantId: string; role: string | null }) {
  const { t } = useI18n();
  const canSet = role === 'MANAGER' || role === 'OWNER';
  return (
    <div role="alert" data-testid="no-edit-password" style={{ margin: '0.7rem 0 0', background: '#b4530914', border: '1.5px solid #b4530955', borderRadius: 10, padding: '0.65rem 0.8rem' }}>
      <strong style={{ display: 'block', fontSize: '0.92rem' }}>{t('orders.noPwTitle')}</strong>
      <p className="small" style={{ margin: '0.25rem 0 0' }}>{t(canSet ? 'orders.noPwManager' : 'orders.noPwCashier')}</p>
      {canSet && (
        <Link href={`/dashboard/restaurants/${restaurantId}/team#edit-password`} className="btn btn-primary" data-testid="no-edit-password-link"
          style={{ display: 'inline-block', marginTop: '0.5rem', padding: '0.4rem 0.9rem', fontSize: '0.85rem' }}>
          {t('orders.noPwGo')}
        </Link>
      )}
    </div>
  );
}

/** A small password sheet for actions that sit behind the edit password (used by the courier picker). */
export function PasswordPrompt({ restaurantId, role, token, title, lead, goLabel, onSubmit, onClose }: {
  restaurantId: string; role: string | null; token: () => string; title: string; lead: string; goLabel: string;
  /** Resolves null when it worked, or the API error code. */
  onSubmit: (pw: string) => Promise<string | null>; onClose: () => void;
}) {
  const { t } = useI18n();
  const isSet = useEditPasswordSet(restaurantId, role, token);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [noPw, setNoPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const missing = noPw || isSet === false;
  const go = async () => {
    setBusy(true);
    const code = await onSubmit(pw);
    setBusy(false);
    if (!code) return;
    if (code === 'EDIT_PASSWORD_INVALID') { setErr(t('orders.cancelPwWrong')); setPw(''); setTimeout(() => ref.current?.focus(), 0); }
    else if (code === 'EDIT_PASSWORD_NOT_SET') setNoPw(true);
    else setErr(t(`errors.${code}`));
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={title}
      style={{ position: 'fixed', inset: 0, background: '#291f27aa', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 70, padding: '1rem' }}>
      <div className="card" style={{ padding: '1.1rem', maxWidth: 380, width: '100%' }} data-testid="edit-password-prompt">
        <strong style={{ fontSize: '1.05rem' }}>{title}</strong>
        <p className="muted small" style={{ margin: '0.3rem 0 0.7rem' }}>{lead}</p>
        {missing ? <NoEditPassword restaurantId={restaurantId} role={role} /> : (
          <>
            <input className="input" style={{ width: '100%' }} dir="ltr" type="password" maxLength={64} autoFocus ref={ref} aria-invalid={!!err}
              aria-label={t('orders.editPw')} value={pw} onChange={(e) => { setPw(e.target.value); if (err) setErr(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && pw) void go(); }} />
            {err && <p role="alert" data-testid="edit-password-prompt-error" style={{ color: 'var(--red-600)', fontWeight: 700, margin: '0.45rem 0 0' }}>{err}</p>}
          </>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('orders.editCancel')}</button>
          {!missing && <button type="button" className="btn btn-primary" disabled={busy || !pw} onClick={() => void go()}>{goLabel}</button>}
        </div>
      </div>
    </div>
  );
}
