'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';

export default function RegisterPage() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // The UI language becomes the account language (verification emails etc).
      await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, locale }),
      });
      const res = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('accessToken', res.accessToken);
      localStorage.setItem('refreshToken', res.refreshToken);
      router.push('/dashboard');
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(t(`errors.${code ?? 'REGISTER_FAILED'}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>{t('auth.registerTitle')}</h1>
        <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
          <input required placeholder={t('auth.name')} value={name}
            onChange={(e) => setName(e.target.value)} />
          <input required type="email" placeholder={t('auth.email')} value={email}
            onChange={(e) => setEmail(e.target.value)} />
          <input required type="password" minLength={8} placeholder={t('auth.passwordHint')} value={password}
            onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="alert-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? t('common.busy') : t('auth.registerBtn')}
          </button>
        </form>
        <p className="muted small" style={{ marginTop: '1rem' }}>
          {t('auth.haveAccount')} <a href="/login">{t('auth.loginBtn')}</a>
        </p>
        </div>
      </main>
    </>
  );
}
