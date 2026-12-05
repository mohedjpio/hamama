'use client';
import { useState } from 'react';
import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import AuthCard from '../../components/AuthCard';
import { Field, P } from '../../components/AuthStage';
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
      <main>
        <AuthCard icon={P.mail} title={t('auth.forgotTitle')} state={sent ? 'ok' : undefined}>
          {sent ? (
            <p className="alert-ok" role="status" style={{ lineHeight: 1.8 }}>{t('auth.forgotSent')}</p>
          ) : (
            <form onSubmit={submit} className="af-form">
              <Field icon={P.mail}>
                <input required type="email" placeholder={t('auth.email')} value={email} autoComplete="email"
                  onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <button className="af-submit" disabled={busy}>{busy ? t('common.busy') : t('auth.forgotBtn')}</button>
            </form>
          )}
          <p className="af-foot">{t('auth.remembered')} <a href="/login">{t('auth.loginBtn')}</a></p>
        </AuthCard>
      </main>
      <Footer />
    </>
  );
}
