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
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>دخول</h1>
        <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
          <input required type="email" placeholder="البريد الإلكتروني" value={email}
            onChange={(e) => setEmail(e.target.value)} />
          <input required type="password" placeholder="كلمة السر" value={password}
            onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="alert-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? '...' : 'دخول'}
          </button>
        </form>
        <p className="muted small" style={{ marginTop: '1rem' }}>
          <a href="/forgot-password">نسيت كلمة السر؟</a>
        </p>
        <p className="muted small" style={{ marginTop: '0.5rem' }}>
          ليس لديك حساب؟ <a href="/register">سجّل الآن</a>
        </p>
        </div>
      </main>
    </>
  );
}

