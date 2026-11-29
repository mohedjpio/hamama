'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      const res = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('accessToken', res.accessToken);
      localStorage.setItem('refreshToken', res.refreshToken);
      router.push('/dashboard');
    } catch {
      setError('تعذر إنشاء الحساب. تأكد من البيانات وحاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>حساب جديد</h1>
        <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
          <input required placeholder="الاسم" value={name}
            onChange={(e) => setName(e.target.value)} />
          <input required type="email" placeholder="البريد الإلكتروني" value={email}
            onChange={(e) => setEmail(e.target.value)} />
          <input required type="password" minLength={8} placeholder="كلمة السر (٨ أحرف على الأقل)" value={password}
            onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="alert-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? '...' : 'إنشاء الحساب'}
          </button>
        </form>
        <p className="muted small" style={{ marginTop: '1rem' }}>
          لديك حساب بالفعل؟ <a href="/login">دخول</a>
        </p>
        </div>
      </main>
    </>
  );
}

