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
interface Member { userId: string; role: string; email: string; name: string; active: boolean; phone?: string | null; hasPin?: boolean }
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
  // The cashier's shift code: written here, never readable back.
  const [pinFor, setPinFor] = useState<Record<string, string>>({});
  // The page opens for managers too, but only the owner runs the staff list.
  const [viewerRole, setViewerRole] = useState<string>('');
  const [editPw, setEditPw] = useState('');
  const [editPwSet, setEditPwSet] = useState<boolean | null>(null);
  // A manager gets names and "has a code" only - no emails, invites or removal.
  const [codes, setCodes] = useState<{ userId: string; name: string; role: string; hasPin: boolean }[]>([]);
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    // The full staff list is the owner's. A manager gets the shift-code list
    // below instead, so a refusal here must not stop the rest of the page.
    // Who is looking decides which calls are made, so no request fails on a normal load.
    const list = await apiFetch<{ role: string; restaurant: { id: string } }[]>('/restaurants', { token: token() }).catch(() => []);
    const mine = list.find((m) => m.restaurant.id === restaurantId)?.role ?? '';
    setViewerRole(mine);
    // The full staff list (emails, invites, removal) is the owner's. A manager gets the shift-code list below.
    const d = mine === 'OWNER' ? await apiFetch<Overview>(`/restaurants/${restaurantId}/staff`, { token: token() }).catch(() => null) : null;
    if (d) setData(d);
    apiFetch<{ members: { userId: string; name: string; role: string; hasPin: boolean }[] }>(`/restaurants/${restaurantId}/staff/shift-codes`, { token: token() })
      .then((r) => setCodes(r.members))
      .catch(() => setCodes([]));
    apiFetch<{ isSet: boolean }>(`/restaurants/${restaurantId}/order-edit-password`, { token: token() })
      .then((r) => setEditPwSet(r.isSet))
      .catch(() => setEditPwSet(null));
    if (d) {
      const taken = new Set([...d.members.map((m) => m.role), ...d.invites.map((i) => i.role)].filter((r) => !MANY.includes(r as StaffRole)));
      setRole((cur) => (cur && !taken.has(cur) ? cur : (ROLES.find((r) => !taken.has(r)) ?? '')));
    }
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
  const savePin = async (userId: string) => {
    const pin = (pinFor[userId] ?? '').trim();
    if (!/^[0-9]{4,8}$/.test(pin)) { setError(t('staff.pinInvalid')); return; }
    setError(''); setOkMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/staff/members/${userId}/pin`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ pin }),
      });
      setPinFor((p) => ({ ...p, [userId]: '' }));
      setOkMsg(t('staff.pinSaved'));
      await load();
    } catch (e) {
      setError(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    }
  };

  const saveEditPassword = async () => {
    const pw = editPw.trim();
    if (pw.length < 4) { setError(t('staff.editPwShort')); return; }
    setError(''); setOkMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/order-edit-password`, {
        method: 'PUT', token: token(), body: JSON.stringify({ password: pw }),
      });
      setEditPw(''); setEditPwSet(true);
      setOkMsg(t('staff.editPwSaved'));
    } catch (e) {
      setError(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    }
  };
  const clearEditPassword = async () => {
    setError(''); setOkMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/order-edit-password`, { method: 'DELETE', token: token() });
      setEditPwSet(false);
      setOkMsg(t('staff.editPwCleared'));
    } catch (e) {
      setError(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    }
  };

  const isOwner = viewerRole === 'OWNER';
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

      <div className="card team-card" id="edit-password" style={{ marginBottom: '1rem' }} data-testid="edit-password-card">
        <h2>{t('staff.editPwTitle')}</h2>
        <p className="muted small" style={{ margin: '0 0 0.6rem' }}>{t('staff.editPwLead')}</p>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="muted small">{editPwSet ? t('staff.editPwSet') : t('staff.editPwNone')}</span>
          <input value={editPw} onChange={(e) => setEditPw(e.target.value)} dir="ltr" type="password" maxLength={64}
            placeholder={t('staff.editPw')} aria-label={t('staff.editPw')}
            style={{ width: 170, padding: '0.3rem 0.45rem', borderRadius: 8, border: '1px solid #00000022' }} />
          <button type="button" className="btn btn-primary" style={{ padding: '0.3rem 0.8rem' }} onClick={() => void saveEditPassword()}>
            {t('staff.editPwSave')}
          </button>
          {editPwSet && (
            <button type="button" className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem' }} onClick={() => void clearEditPassword()}>
              {t('staff.editPwClear')}
            </button>
          )}
        </div>
      </div>

      <div className="team-grid">
        {isOwner && (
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
                {m.role === 'CASHIER' && (
                  <span style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }} data-testid="pin-row">
                    <span className="muted small">{m.hasPin ? t('staff.pinSet') : t('staff.pinNone')}</span>
                    <input value={pinFor[m.userId] ?? ''} onChange={(e) => setPinFor((p) => ({ ...p, [m.userId]: e.target.value }))}
                      dir="ltr" inputMode="numeric" maxLength={8} placeholder={t('staff.pin')} aria-label={t('staff.pin')}
                      style={{ width: 84, padding: '0.25rem 0.4rem', borderRadius: 8, border: '1px solid #00000022', fontSize: '0.82rem' }} />
                    <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.55rem', fontSize: '0.8rem' }}
                      onClick={() => void savePin(m.userId)}>{t('staff.pinSave')}</button>
                  </span>
                )}
                {isOwner && m.role !== 'OWNER' && <button type="button" className="btn btn-ghost team-x" onClick={() => act(`members/${m.userId}`)}>{t('staff.remove')}</button>}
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
                {isOwner && <button type="button" className="btn btn-ghost team-x" onClick={() => act(`invites/${i.id}`)}>{t('staff.revoke')}</button>}
              </li>
            ))}
          </ul>
        </div>
        )}

        {!isOwner && (
          <div className="card team-card" data-testid="shift-codes">
            <h2>{t('staff.codesTitle')}</h2>
            <p className="muted small" style={{ margin: '0 0 0.6rem' }}>{t('staff.codesLead')}</p>
            <ul className="team-list">
              {codes.map((m) => (
                <li key={m.userId}>
                  <div>
                    <strong>{m.name}</strong>
                    <small>{t(`staff.role.${m.role}`)}</small>
                  </div>
                  <span className="muted small">{m.hasPin ? t('staff.pinSet') : t('staff.pinNone')}</span>
                  {m.role !== 'OWNER' && (
                    <span style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
                      <input value={pinFor[m.userId] ?? ''} onChange={(e) => setPinFor((p) => ({ ...p, [m.userId]: e.target.value }))}
                        dir="ltr" inputMode="numeric" maxLength={8} placeholder={t('staff.pin')} aria-label={t('staff.pin')}
                        style={{ width: 84, padding: '0.25rem 0.4rem', borderRadius: 8, border: '1px solid #00000022', fontSize: '0.82rem' }} />
                      <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.55rem', fontSize: '0.8rem' }}
                        onClick={() => void savePin(m.userId)}>{t('staff.pinSave')}</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {isOwner && (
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
        </form>
        )}
        {!isOwner && (okMsg || error) && (
          <div className="card team-card">
            {okMsg && <p className="team-ok" role="status">{okMsg}</p>}
            {error && <p className="alert-error" role="alert">{error}</p>}
          </div>
        )}
      </div>
    </main>
  );
}
