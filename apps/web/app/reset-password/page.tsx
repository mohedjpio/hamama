'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useI18n();
  const tokenFromUrl = params.get('token') ?? '';
  const [token, setToken] = useState(tokenFromUrl);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError(t('auth.resetTooShort')); return; }
    if (password !== confirm) { setError(t('auth.resetMismatch')); return; }
    setBusy(true);
    try {
      await apiFetch('/auth/password/reset', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword: password }),
      });
      router.push('/login?reset=1');
    } catch {
      setError(t('auth.resetInvalid'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
      {!tokenFromUrl && (
        <input required placeholder={t('auth.tokenFromEmail')} value={token}
          onChange={(e) => setToken(e.target.value)} />
      )}
      <input required type="password" placeholder={t('auth.newPassword')} value={password}
        onChange={(e) => setPassword(e.target.value)} />
      <input required type="password" placeholder={t('auth.confirmPassword')} value={confirm}
        onChange={(e) => setConfirm(e.target.value)} />
      {error && <p role="alert" className="alert-error">{error}</p>}
      <button className="btn btn-primary btn-block" disabled={busy}>
        {busy ? t('common.busy') : t('auth.resetBtn')}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  const { t } = useI18n();
  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>{t('auth.resetTitle')}</h1>
        <Suspense fallback={<p style={{ marginTop: '1.5rem' }}>...</p>}>
          <ResetForm />
        </Suspense>
        <p className="muted small" style={{ marginTop: '1rem' }}>
          <a href="/forgot-password">{t('auth.newLink')}</a>
        </p>
        </div>
      </main>
    </>
  );
}
