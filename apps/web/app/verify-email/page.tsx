'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import AuthCard from '../../components/AuthCard';
import { Field, P } from '../../components/AuthStage';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';

function VerifyResult() {
  const params = useSearchParams();
  const { t } = useI18n();
  const tokenFromUrl = params.get('token') ?? '';
  const [token, setToken] = useState(tokenFromUrl);
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | 'fail'>(tokenFromUrl ? 'busy' : 'idle');

  async function verify(tok: string) {
    setState('busy');
    try {
      await apiFetch('/auth/email/verify', { method: 'POST', body: JSON.stringify({ token: tok }) });
      setState('ok');
    } catch {
      setState('fail');
    }
  }

  useEffect(() => {
    if (tokenFromUrl) void verify(tokenFromUrl);
  }, [tokenFromUrl]);

  if (state === 'ok') {
    return (
      <>
        <p role="status" className="alert-ok" style={{ lineHeight: 1.8 }}>{t('auth.verifyOk')}</p>
        <p className="af-foot"><a href="/dashboard">{t('owner.navOverview')}</a></p>
      </>
    );
  }
  if (state === 'busy') return <p>{t('auth.verifyBusy')}</p>;
  return (
    <div className="af-form">
      {state === 'fail' && <p role="alert" className="alert-error">{t('auth.verifyFail')}</p>}
      <Field icon={P.key}>
        <input placeholder={t('auth.verifyToken')} value={token} onChange={(e) => setToken(e.target.value)} />
      </Field>
      <button className="af-submit" onClick={() => void verify(token)} disabled={!token}>{t('auth.verifyBtn')}</button>
    </div>
  );
}

export default function VerifyEmailPage() {
  const { t } = useI18n();
  return (
    <>
      <Nav />
      <main>
        <AuthCard icon={P.mail} title={t('auth.verifyTitle')}>
          <Suspense fallback={<p>...</p>}>
            <VerifyResult />
          </Suspense>
        </AuthCard>
      </main>
      <Footer />
    </>
  );
}
