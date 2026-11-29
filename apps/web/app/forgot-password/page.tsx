'use client';
import { useState } from 'react';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      // Uniform 202 whether or not the email exists (no enumeration).
      await apiFetch('/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }) });
      setSent(true);
    } catch {
      // Even EMAIL_MONTHLY_LIMIT shows the generic message: never leak that
      // the account exists.
      setSent(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>{t('auth.forgotTitle')}</h1>
        {sent ? (
          <p className="alert-ok" style={{ marginTop: '1.5rem', lineHeight: 1.8 }}>
            {t('auth.forgotSent')}
          </p>
        ) : (
          <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
            <input required type="email" placeholder={t('auth.email')} value={email}
              onChange={(e) => setEmail(e.target.value)} />
            <button className="btn btn-primary btn-block" disabled={busy}>
              {busy ? t('common.busy') : t('auth.forgotBtn')}
            </button>
          </form>
        )}
        <p className="muted small" style={{ marginTop: '1rem' }}>
          {t('auth.remembered')} <a href="/login">{t('auth.loginBtn')}</a>
        </p>
        </div>
      </main>
    </>
  );
}
