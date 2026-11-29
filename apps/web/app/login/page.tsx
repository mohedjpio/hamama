'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';
import SoulBackdrop from '../../components/SoulBackdrop';
import SpotArt from '../../components/SpotArt';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [twoFactorToken, setTwoFactorToken] = useState('');
  const [code, setCode] = useState('');

  type LoginResponse =
    | { accessToken: string; refreshToken: string; user: { id: string; email: string; name: string } }
    | { requiresTwoFactor: true; twoFactorToken: string };

  function finish(res: { accessToken: string; refreshToken: string; user?: { email: string } }) {
    localStorage.setItem('accessToken', res.accessToken);
    localStorage.setItem('refreshToken', res.refreshToken);
    if (res.user?.email) localStorage.setItem('userEmail', res.user.email);
    router.push('/dashboard');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<LoginResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if ('requiresTwoFactor' in res) {
        setTwoFactorToken(res.twoFactorToken);
        setCode('');
      } else {
        finish(res);
      }
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(t(`errors.${code ?? 'GENERIC'}`));
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ accessToken: string; refreshToken: string; user: { email: string } }>('/auth/login/2fa', {
        method: 'POST',
        body: JSON.stringify({ twoFactorToken, code }),
      });
      finish(res);
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === 'INVALID_CREDENTIALS' ? t('auth.badTwoFactor') : t(`errors.${c ?? 'GENERIC'}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Nav />
      <main className="container">
        <div className="auth-split">
        <div className="auth-aside" aria-hidden="true">
          <SoulBackdrop variant="auth" parallax={22} />
          <SpotArt kind="cup" />
          <p className="auth-aside-caption">{t('home.lead')}</p>
        </div>
        <div className="container-narrow" style={{ padding: 0, width: '100%' }}>
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>{t('auth.loginTitle')}</h1>
        {twoFactorToken ? (
          <form onSubmit={submitCode} className="form-stack" style={{ marginTop: "1.5rem" }}>
            <p className="muted small">{t('auth.twoFactorHint')}</p>
            <input required inputMode="numeric" pattern="[0-9]{6}" placeholder="123456" value={code}
              onChange={(e) => setCode(e.target.value)} aria-label="2FA code" autoFocus />
            {error && <p className="alert-error">{error}</p>}
            <button className="btn btn-primary btn-block" disabled={busy}>
              {busy ? t('common.busy') : t('auth.twoFactorBtn')}
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => { setTwoFactorToken(''); setError(''); }}>
              {t('common.back')}
            </button>
          </form>
        ) : (
        <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
          <input required type="email" placeholder={t('auth.email')} value={email}
            onChange={(e) => setEmail(e.target.value)} />
          <input required type="password" placeholder={t('auth.password')} value={password}
            onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="alert-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? t('common.busy') : t('auth.loginBtn')}
          </button>
        </form>
        )}
        <p className="muted small" style={{ marginTop: '1rem' }}>
          <a href="/forgot-password">{t('auth.forgot')}</a>
        </p>
        <p className="muted small" style={{ marginTop: '0.5rem' }}>
          {t('auth.noAccount')} <a href="/register">{t('auth.registerNow')}</a>
        </p>
        </div>
        </div>
        </div>
      </main>
    </>
  );
}
