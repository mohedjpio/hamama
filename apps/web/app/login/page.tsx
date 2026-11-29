'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('accessToken', res.accessToken);
      localStorage.setItem('refreshToken', res.refreshToken);
      router.push('/dashboard');
    } catch {
      setError('البريد أو كلمة السر غير صحيحة');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Nav />
      <main style={{ maxWidth: 420 }}>
        <h1>دخول</h1>
        <form onSubmit={submit} style={{ display: 'grid', gap: '0.75rem', marginTop: '1.5rem' }}>
          <input required type="email" placeholder="البريد الإلكتروني" value={email}
            onChange={(e) => setEmail(e.target.value)} style={inputStyle} />
          <input required type="password" placeholder="كلمة السر" value={password}
            onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
          {error && <p style={{ color: '#ff7a5c' }}>{error}</p>}
          <button className="cta" disabled={busy} style={{ border: 0, cursor: 'pointer' }}>
            {busy ? '...' : 'دخول'}
          </button>
        </form>
        <p style={{ marginTop: '1rem', color: '#93a1b0' }}>
          <a href="/forgot-password" style={{ color: '#e2552f' }}>نسيت كلمة السر؟</a>
        </p>
        <p style={{ marginTop: '0.5rem', color: '#93a1b0' }}>
          ليس لديك حساب؟ <a href="/register" style={{ color: '#e2552f' }}>سجّل الآن</a>
        </p>
      </main>
    </>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '0.7rem', borderRadius: 8, border: '1px solid #2b3a49',
  background: '#131a22', color: '#e7edf3', fontSize: '1rem',
};
