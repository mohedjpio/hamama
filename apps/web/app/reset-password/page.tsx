'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import AuthCard from '../../components/AuthCard';
import { Field, PasswordInput, P } from '../../components/AuthStage';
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
    <form onSubmit={submit} className="af-form">
      {!tokenFromUrl && (
        <Field icon={P.key}>
          <input required placeholder={t('auth.tokenFromEmail')} value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
      )}
      <PasswordInput value={password} onChange={setPassword} placeholder={t('auth.newPassword')} autoComplete="new-password" />
      <PasswordInput value={confirm} onChange={setConfirm} placeholder={t('auth.confirmPassword')} autoComplete="new-password" />
      {error && <p role="alert" className="alert-error">{error}</p>}
      <button className="af-submit" disabled={busy}>{busy ? t('common.busy') : t('auth.resetBtn')}</button>
    </form>
  );
}

export default function ResetPasswordPage() {
  const { t } = useI18n();
  return (
    <>
      <Nav />
      <main>
        <AuthCard icon={P.lock} title={t('auth.resetTitle')}>
          <Suspense fallback={<p>...</p>}>
            <ResetForm />
          </Suspense>
          <p className="af-foot"><a href="/forgot-password">{t('auth.newLink')}</a></p>
        </AuthCard>
      </main>
      <Footer />
    </>
  );
}
