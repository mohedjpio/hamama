'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Nav from '../../components/Nav';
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenFromUrl]);

  if (state === 'ok') {
    return (
      <p role="status" className="alert-ok" style={{ marginTop: '1.5rem', lineHeight: 1.8 }}>
        {t('auth.verifyOk')}
      </p>
    );
  }
  if (state === 'busy') return <p style={{ marginTop: '1.5rem' }}>{t('auth.verifyBusy')}</p>;
  return (
    <div className="form-stack" style={{ marginTop: '1.5rem' }}>
      {state === 'fail' && (
        <p role="alert" className="alert-error">
          {t('auth.verifyFail')}
        </p>
      )}
      <input placeholder={t('auth.verifyToken')} value={token}
        onChange={(e) => setToken(e.target.value)} />
      <button className="btn btn-primary btn-block" onClick={() => void verify(token)} disabled={!token}>
        {t('auth.verifyBtn')}
      </button>
    </div>
  );
}

export default function VerifyEmailPage() {
  const { t } = useI18n();
  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>{t('auth.verifyTitle')}</h1>
        <Suspense fallback={<p style={{ marginTop: '1.5rem' }}>...</p>}>
          <VerifyResult />
        </Suspense>
        </div>
      </main>
    </>
  );
}
