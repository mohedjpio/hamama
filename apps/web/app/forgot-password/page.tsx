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
      <main style={{ maxWidth: 420 }}>
        <h1>نسيت كلمة السر</h1>
        {sent ? (
          <p style={{ marginTop: '1.5rem', lineHeight: 1.8 }}>
            لو البريد ده مسجل عندنا، وصلك رابط إعادة التعيين. الرابط صالح لمدة ساعة.
            لو لم يصلك، تأكد من مجلد الرسائل غير المرغوبة.
          </p>
        ) : (
          <form onSubmit={submit} style={{ display: 'grid', gap: '0.75rem', marginTop: '1.5rem' }}>
            <input required type="email" placeholder="البريد الإلكتروني" value={email}
              onChange={(e) => setEmail(e.target.value)} style={inputStyle} />
            <button className="cta" disabled={busy} style={{ border: 0, cursor: 'pointer' }}>
              {busy ? '...' : 'أرسل رابط إعادة التعيين'}
            </button>
          </form>
        )}
        <p style={{ marginTop: '1rem', color: '#93a1b0' }}>
          تذكرتها؟ <a href="/login" style={{ color: '#e2552f' }}>دخول</a>
        </p>
      </main>
    </>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '0.7rem', borderRadius: 8, border: '1px solid #2b3a49',
  background: '#131a22', color: '#e7edf3', fontSize: '1rem',
};
