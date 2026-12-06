'use client';
import { useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../I18n';
import { PasswordPrompt } from '../owner/EditPasswordUi';
import type { CourierAccount, Order } from './types';

export default function CourierEditor({ restaurantId, order, token, couriers, onSaved, locked, role }: {
  restaurantId: string; order: Order; token: () => string; couriers: CourierAccount[]; onSaved: () => Promise<void>; locked?: boolean; role: string | null;
}) {
  const { t } = useI18n();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // Changing the courier is an edit: a cashier or manager types the edit password first; the owner does not.
  const needsPw = role === 'CASHIER' || role === 'MANAGER';
  const [pending, setPending] = useState<{ to: string | null } | null>(null);

  /** The courier is always an account of this restaurant; name and phone come from it. Resolves null on success, else the error code. */
  const assign = async (courierUserId: string | null, editPassword?: string): Promise<string | null> => {
    setBusy(true);
    setMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/courier-assignment`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ courierUserId, ...(editPassword ? { editPassword } : {}) }),
      });
      setMsg(t('orders.courierAssigned'));
      await onSaved();
      return null;
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'GENERIC';
      if (!editPassword) setMsg(t(`errors.${code}`));
      return code;
    } finally {
      setBusy(false);
    }
  };

  // The select already shows the courier's name; here we show the phone that came with the account.
  // Orders assigned before the picker existed have no account, so they keep their typed name and phone.
  const info = order.courierUserId ? (
    order.courierPhone
      ? <a href={`tel:${order.courierPhone}`} dir="ltr" style={{ fontSize: '0.85rem', color: 'var(--violet-600)', fontWeight: 700, textDecoration: 'none' }}>{order.courierPhone}</a>
      : <span className="muted small">{t('orders.courierNoPhone')}</span>
  ) : (order.courierName || order.courierPhone) ? (
    <span style={{ fontSize: '0.85rem' }}>
      {order.courierName}{' '}
      {order.courierPhone ? <a href={`tel:${order.courierPhone}`} dir="ltr" style={{ color: 'var(--violet-600)', fontWeight: 700, textDecoration: 'none' }}>{order.courierPhone}</a> : null}
    </span>
  ) : null;

  if (locked) {
    return (
      <p className="muted small" style={{ margin: '0.5rem 0 0' }}>
        🛵 {info} · {t('orders.courierLocked')}
      </p>
    );
  }
  return (
    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.6rem', padding: '0.5rem 0.6rem', background: '#7c3aed10', borderRadius: 10 }}>
      <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>🛵 {t('orders.courier')}</span>
      {couriers.length > 0 ? (
        <select
          aria-label={t('orders.courierAssign')}
          value={order.courierUserId ?? ''}
          disabled={busy}
          onChange={(e) => { const to = e.target.value || null; if (needsPw) setPending({ to }); else void assign(to); }}
          className="input" style={{ maxWidth: 190, padding: '0.3rem 0.5rem', fontSize: '0.85rem' }}
        >
          <option value="">{t('orders.courierNone')}</option>
          {couriers.map((c) => <option key={c.userId} value={c.userId}>{c.name}</option>)}
        </select>
      ) : (
        <span className="muted small">{t('orders.courierNoneAdded')}</span>
      )}
      {info}
      {msg && <span className="muted small">{msg}</span>}
      {pending && (
        <PasswordPrompt restaurantId={restaurantId} role={role} token={token}
          title={t('orders.courierPwTitle')} lead={t('orders.courierPwLead')} goLabel={t('orders.courierPwGo')}
          onClose={() => setPending(null)}
          onSubmit={async (pw) => { const code = await assign(pending.to, pw); if (!code) setPending(null); return code; }} />
      )}
    </div>
  );
}
