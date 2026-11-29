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
      <p role="status" style={{ marginTop: '1.5rem', lineHeight: 1.8 }}>
        تم تأكيد بريدك الإلكتروني بنجاح. يمكنك الآن{' '}
        <a href="/login" style={{ color: '#e2552f' }}>تسجيل الدخول</a>.
      </p>
    );
  }
  if (state === 'busy') return <p style={{ marginTop: '1.5rem' }}>جارٍ التأكيد...</p>;
  return (
    <div style={{ marginTop: '1.5rem', display: 'grid', gap: '0.75rem' }}>
      {state === 'fail' && (
        <p role="alert" style={{ color: '#ff7a5c' }}>
          الرابط غير صالح أو منتهي. الصق الرمز من البريد أو سجّل من جديد.
        </p>
      )}
      <input placeholder="رمز التأكيد من البريد" value={token}
        onChange={(e) => setToken(e.target.value)} style={inputStyle} />
      <button className="cta" onClick={() => void verify(token)} disabled={!token}
        style={{ border: 0, cursor: 'pointer' }}>
        تأكيد
      </button>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <>
      <Nav />
      <main style={{ maxWidth: 420 }}>
        <h1>تأكيد البريد الإلكتروني</h1>
        <Suspense fallback={<p style={{ marginTop: '1.5rem' }}>...</p>}>
          <VerifyResult />
        </Suspense>
      </main>
    </>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '0.7rem', borderRadius: 8, border: '1px solid #2b3a49',
  background: '#131a22', color: '#e7edf3', fontSize: '1rem',
};
