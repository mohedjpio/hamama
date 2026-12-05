'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';
import Footer from '../../components/Footer';

interface Preview { restaurantName: string; role: string; email: string; accountExists: boolean }

function Accept() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const { t } = useI18n();
  const [pv, setPv] = useState<Preview | null>(null);
  const [state, setState] = useState<'loading' | 'invalid' | 'ready' | 'done'>('loading');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [me, setMe] = useState('');

  useEffect(() => {
    if (!token) { setState('invalid'); return; }
    apiFetch<Preview>(`/invites/preview?token=${encodeURIComponent(token)}`)
      .then((p) => { setPv(p); setState('ready'); })
      .catch(() => setState('invalid'));
    setMe(localStorage.getItem('userEmail') ?? '');
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await apiFetch('/invites/accept', { method: 'POST', body: JSON.stringify({ token, name: name.trim(), password }) });
      setState('done');
    } catch (err) { setError(t(`errors.${(err as { code?: string }).code ?? 'GENERIC'}`)); }
    finally { setBusy(false); }
  }
  async function claim() {
    setBusy(true); setError('');
    try {
      await apiFetch('/invites/claim', { method: 'POST', token: localStorage.getItem('accessToken') ?? '', body: JSON.stringify({ token }) });
      setState('done');
    } catch (err) { setError(t(`errors.${(err as { code?: string }).code ?? 'GENERIC'}`)); }
    finally { setBusy(false); }
  }

  return (
    <>
    <main className="container accept">
      <div className="card accept-card">
        {state === 'loading' && <p className="muted" role="status">{t('accept.loading')}</p>}
        {state === 'invalid' && <><h1>{t('accept.title')}</h1><p className="alert-error" role="alert">{t('accept.invalid')}</p></>}
        {state === 'done' && <><h1>{t('accept.title')}</h1><p className="team-ok" role="status">{t('accept.done')}</p><Link className="btn btn-primary" href="/login">{t('accept.login')}</Link></>}
        {state === 'ready' && pv && (
          <>
            <h1>{t('accept.title')}</h1>
            <p className="lead">{t('accept.lead')} <b>{pv.restaurantName}</b> {t('accept.asRole')} <span className={'team-role r-' + pv.role.toLowerCase()}>{t(`staff.role.${pv.role}`)}</span></p>
            <p className="muted small" dir="ltr">{pv.email}</p>
            {!pv.accountExists ? (
              <form onSubmit={submit} className="accept-form">
                <label className="team-field">{t('accept.name')}<input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
                <label className="team-field">{t('accept.password')}<input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
                <button className="btn btn-primary" disabled={busy}>{t('accept.submit')}</button>
              </form>
            ) : me.toLowerCase() === pv.email.toLowerCase() ? (
              <button className="btn btn-primary" onClick={claim} disabled={busy}>{t('accept.claim')}</button>
            ) : (
              <><p>{t('accept.existing')}</p><p className="muted small">{t('accept.needLogin')}</p><Link className="btn btn-primary" href="/login">{t('accept.login')}</Link></>
            )}
            {error && <p className="alert-error" role="alert">{error}</p>}
          </>
        )}
      </div>
    </main>
    <Footer />
    </>
  );
}

export default function AcceptInvitePage() {
  return (
    <>
      <Nav />
      <Suspense fallback={null}><Accept /></Suspense>
    </>
  );
}
