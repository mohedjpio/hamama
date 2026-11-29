'use client';
import { useState } from 'react';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

export default function ForgotPasswordPage() {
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
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'EMAIL_MONTHLY_LIMIT') {
        setSent(true); // do not leak that the account exists; the message below stays generic
      } else {
        setSent(true);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Nav />
      <main className="container-narrow">
        <div className="card card-lift" style={{ padding: "2rem" }}>
        <h1>نسيت كلمة السر</h1>
        {sent ? (
          <p className="alert-ok" style={{ marginTop: '1.5rem', lineHeight: 1.8 }}>
            لو البريد ده مسجل عندنا، وصلك رابط إعادة التعيين. الرابط صالح لمدة ساعة.
            لو لم يصلك، تأكد من مجلد الرسائل غير المرغوبة.
          </p>
        ) : (
          <form onSubmit={submit} className="form-stack" style={{ marginTop: "1.5rem" }}>
            <input required type="email" placeholder="البريد الإلكتروني" value={email}
              onChange={(e) => setEmail(e.target.value)} />
            <button className="btn btn-primary btn-block" disabled={busy}>
              {busy ? '...' : 'أرسل رابط إعادة التعيين'}
            </button>
          </form>
        )}
        <p className="muted small" style={{ marginTop: '1rem' }}>
          تذكرتها؟ <a href="/login">دخول</a>
        </p>
        </div>
      </main>
    </>
  );
}

