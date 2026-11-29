'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const tokenFromUrl = params.get('token') ?? '';
  const [token, setToken] = useState(tokenFromUrl);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('كلمة السر لازم تكون 8 أحرف على الأقل'); return; }
    if (password !== confirm) { setError('كلمتا السر غير متطابقتين'); return; }
    setBusy(true);
    try {
      await apiFetch('/auth/password/reset', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword: password }),
      });
      router.push('/login?reset=1');
    } catch {
      setError('الرابط غير صالح أو منتهي. اطلب رابطاً جديداً.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ display: 'grid', gap: '0.75rem', marginTop: '1.5rem' }}>
      {!tokenFromUrl && (
        <input required placeholder="الرمز من البريد" value={token}
          onChange={(e) => setToken(e.target.value)} style={inputStyle} />
      )}
      <input required type="password" placeholder="كلمة السر الجديدة" value={password}
        onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
      <input required type="password" placeholder="تأكيد كلمة السر" value={confirm}
        onChange={(e) => setConfirm(e.target.value)} style={inputStyle} />
      {error && <p role="alert" style={{ color: '#ff7a5c' }}>{error}</p>}
      <button className="cta" disabled={busy} style={{ border: 0, cursor: 'pointer' }}>
        {busy ? '...' : 'تعيين كلمة السر'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <>
      <Nav />
      <main style={{ maxWidth: 420 }}>
        <h1>إعادة تعيين كلمة السر</h1>
        <Suspense fallback={<p style={{ marginTop: '1.5rem' }}>...</p>}>
          <ResetForm />
        </Suspense>
        <p style={{ marginTop: '1rem', color: '#93a1b0' }}>
          <a href="/forgot-password" style={{ color: '#e2552f' }}>طلب رابط جديد</a>
        </p>
      </main>
    </>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '0.7rem', borderRadius: 8, border: '1px solid #2b3a49',
  background: '#131a22', color: '#e7edf3', fontSize: '1rem',
};
