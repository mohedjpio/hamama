'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

function VerifyResult() {
  const params = useSearchParams();
  const tokenFromUrl = params.get('token') ?? '';
  const [token, setToken] = useState(tokenFromUrl);
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | 'fail'>(tokenFromUrl ? 'busy' : 'idle');

  async function verify(t: string) {
    setState('busy');
    try {
      await apiFetch('/auth/email/verify', { method: 'POST', body: JSON.stringify({ token: t }) });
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
        تم تأكيد بريدك الإلكتروني بنجاح. يمكنك الآن{' '}
        <a href="/login">تسجيل الدخول</a>.
      </p>
    );
  }
  if (state === 'busy') return <p style={{ marginTop: '1.5rem' }}>جارٍ التأكيد...</p>;
  return (
    <div className="form-stack" style={{ marginTop: '1.5rem' }}>
      {state === 'fail' && (
        <p role="alert" className="alert-error">
          الرابط غير صالح أو منتهي. الصق الرمز من البريد أو سجّل من جديد.
        </p>
      )}
      <input placeholder="رمز التأكيد من البريد" value={token}
        onChange={(e) => setToken(e.target.value)} />
      <button className="btn btn-primary btn-block" onClick={() => void verify(token)} disabled={!token}>
        تأكيد
      </button>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>تأكيد البريد الإلكتروني</h1>
        <Suspense fallback={<p style={{ marginTop: '1.5rem' }}>...</p>}>
          <VerifyResult />
        </Suspense>
        </div>
      </main>
    </>
  );
}

