'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { apiFetch } from '../../../../../lib/api';
import { useI18n } from '../../../../../components/I18n';

type StaffRole = 'MANAGER' | 'CASHIER' | 'KITCHEN' | 'COURIER';
const ROLES: StaffRole[] = ['MANAGER', 'CASHIER', 'KITCHEN', 'COURIER'];
/** Couriers are many per restaurant: the plan caps their count instead of one-per-role. */
const MANY: StaffRole[] = ['COURIER'];
interface Member { userId: string; role: string; email: string; name: string; active: boolean }
interface Invite { id: string; email: string; role: StaffRole; expiresAt: string }
interface Overview { staffAllowed: boolean; members: Member[]; invites: Invite[]; courierSeats: { used: number; max: number } }

export default function TeamPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const { t } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    const d = await apiFetch<Overview>(`/restaurants/${restaurantId}/staff`, { token: token() });
    setData(d);
    const taken = new Set([...d.members.map((m) => m.role), ...d.invites.map((i) => i.role)].filter((r) => !MANY.includes(r as StaffRole)));
    setRole((cur) => (cur && !taken.has(cur) ? cur : (ROLES.find((r) => !taken.has(r)) ?? '')));
  }, [restaurantId]);
  useEffect(() => { void load().catch(() => {}); }, [load]);

  const taken = new Set([...(data?.members ?? []).map((m) => m.role), ...(data?.invites ?? []).map((i) => i.role)]
    .filter((r) => !MANY.includes(r as StaffRole)));
  const free = ROLES.filter((r) => !taken.has(r));
  const errMsg = (e: unknown) => t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!role) return;
    setBusy(true); setError(''); setOkMsg('');
    try {
      const r = await apiFetch<{ emailSent: boolean }>(`/restaurants/${restaurantId}/staff/invites`, {
        method: 'POST', token: token(), body: JSON.stringify({ email: email.trim(), role }),
      });
      setOkMsg(r.emailSent ? `${t('staff.sent')} ${email.trim()}` : t('staff.emailFailed'));
      setEmail('');
      await load();
    } catch (err) { setError(errMsg(err)); }
    finally { setBusy(false); }
  }

  async function act(path: string) {
    setError('');
    try { await apiFetch(`/restaurants/${restaurantId}/staff/${path}`, { method: 'DELETE', token: token() }); await load(); }
    catch (err) { setError(errMsg(err)); }
  }

  const planBlocked = data !== null && !data.staffAllowed;
  const hasInactive = data?.members.some((m) => !m.active);

  return (
    <main className="team">
      <h1 className="team-title">{t('staff.title')}</h1>
      <p className="muted">{t('staff.lead')}</p>

      {planBlocked && (
        <div className="team-plan" role="status">
          <div>
            <strong>{t('staff.freeTitle')}</strong>
            <p>{t('staff.freeBody')}</p>
          </div>
          <Link href={`/dashboard/restaurants/${restaurantId}/billing`} className="btn btn-primary">{t('staff.upgrade')}</Link>
        </div>
      )}
      {hasInactive && <p className="team-note" role="status">{t('staff.inactiveNote')}</p>}

      <div className="team-grid">
        <div className="card team-card">
          <h2>{t('staff.members')}</h2>
          <ul className="team-list">
            {(data?.members ?? []).map((m) => (
              <li key={m.userId} className={m.active ? '' : 'inactive'}>
                <div>
                  <strong>{m.name}</strong>
                  <small dir="ltr">{m.email}</small>
                </div>
                <span className={'team-role r-' + m.role.toLowerCase()}>{t(`staff.role.${m.role}`)}</span>
                {!m.active && <span className="team-flag">{t('staff.inactive')}</span>}
                {m.role !== 'OWNER' && <button type="button" className="btn btn-ghost team-x" onClick={() => act(`members/${m.userId}`)}>{t('staff.remove')}</button>}
              </li>
            ))}
          </ul>
          <h2 style={{ marginTop: '1.4rem' }}>{t('staff.pending')}</h2>
          {data && data.invites.length === 0 && <p className="muted small">{t('staff.noPending')}</p>}
          <ul className="team-list">
            {(data?.invites ?? []).map((i) => (
              <li key={i.id}>
                <div><strong dir="ltr">{i.email}</strong><small>{t('staff.expires')} {new Date(i.expiresAt).toLocaleDateString()}</small></div>
                <span className={'team-role r-' + i.role.toLowerCase()}>{t(`staff.role.${i.role}`)}</span>
                <button type="button" className="btn btn-ghost team-x" onClick={() => act(`invites/${i.id}`)}>{t('staff.revoke')}</button>
              </li>
            ))}
          </ul>
        </div>

        <form className="card team-card" onSubmit={invite}>
          <h2>{t('staff.inviteTitle')}</h2>
          <label className="team-field">{t('staff.email')}
            <input type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <fieldset className="team-roles">
            <legend>{t('staff.roleLabel')}</legend>
            {ROLES.map((r) => (
              <label key={r} className={'team-roleopt' + (role === r ? ' sel' : '') + (taken.has(r) ? ' taken' : '')}>
                <input type="radio" name="role" value={r} disabled={taken.has(r)} checked={role === r} onChange={() => setRole(r)} />
                <span><b>{t(`staff.role.${r}`)}</b>{taken.has(r) && <em>{t('staff.roleTaken')}</em>}<small>{t(`staff.roleDesc.${r}`)}</small>
                  {r === 'COURIER' && data && (
                    <small className="muted">
                      {data.courierSeats.max === 0
                        ? t('staff.courierSeatsNone')
                        : `${t('staff.courierSeats')}: ${data.courierSeats.used} ${t('staff.courierSeatsOf')} ${data.courierSeats.max}`}
                    </small>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
          {data && free.length === 0 && <p className="muted small">{t('staff.allTaken')}</p>}
          <button className="btn btn-primary" disabled={busy || !role || !email}>{busy ? t('staff.sending') : t('staff.send')}</button>
          {error && <p className="alert-error" role="alert">{error}</p>}
          {okMsg && <p className="team-ok" role="status">{okMsg}</p>}
        </form>
      </div>
    </main>
  );
}
