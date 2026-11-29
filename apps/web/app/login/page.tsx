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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('accessToken', res.accessToken);
      localStorage.setItem('refreshToken', res.refreshToken);
      router.push('/dashboard');
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(t(`errors.${code ?? 'GENERIC'}`));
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
