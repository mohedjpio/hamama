'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

interface Overview {
  restaurants: number;
  users: number;
  subscriptionsByStatus: Record<string, number>;
}

interface AdminRestaurant {
  id: string;
  name: string;
  slug: string;
  owner: { email: string; name: string } | null;
  subscription: { status: string; plan: string; interval: string } | null;
}

interface AdminUser {
  id: string;
  email: string;
  name: string;
  restaurants: number;
  emailVerified: boolean;
}

interface AuditEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  adminEmail: string | null;
  createdAt: string;
}

interface Coupon {
  id: string;
  code: string;
  percentOff: number | null;
  amountOff: string | null;
  isActive: boolean;
  _count: { redemptions: number };
}

export default function AdminPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [query, setQuery] = useState('');
  const [couponForm, setCouponForm] = useState({ code: '', percentOff: '' });
  const [error, setError] = useState('');

  const token = () => localStorage.getItem('accessToken')!;

  const load = useCallback(async (q = '') => {
    try {
      const [o, r, u, a, c] = await Promise.all([
        apiFetch<Overview>('/admin/overview', { token: token() }),
        apiFetch<AdminRestaurant[]>(`/admin/restaurants${q ? `?query=${encodeURIComponent(q)}` : ''}`, { token: token() }),
        apiFetch<AdminUser[]>('/admin/users', { token: token() }),
        apiFetch<AuditEntry[]>('/admin/audit-log?take=20', { token: token() }),
        apiFetch<Coupon[]>('/admin/coupons', { token: token() }),
      ]);
      setOverview(o); setRestaurants(r); setUsers(u); setAudit(a); setCoupons(c);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401) router.push('/login');
      else if (status === 403) setError('هذا الحساب ليس مدير منصة.');
      else setError('تعذر تحميل بيانات الإدارة.');
    }
  }, [router]);

  useEffect(() => {
    if (!localStorage.getItem('accessToken')) { router.push('/login'); return; }
    void load();
  }, [load, router]);

  async function suspend(id: string) {
    await apiFetch(`/admin/restaurants/${id}/suspend`, { method: 'POST', token: token(), body: JSON.stringify({}) });
    void load(query);
  }

  async function unsuspend(id: string) {
    await apiFetch(`/admin/restaurants/${id}/unsuspend`, { method: 'POST', token: token(), body: JSON.stringify({}) });
    void load(query);
  }

  async function createCoupon(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/admin/coupons', {
      method: 'POST', token: token(),
      body: JSON.stringify({ code: couponForm.code, percentOff: Number(couponForm.percentOff) }),
    });
    setCouponForm({ code: '', percentOff: '' });
    void load(query);
  }

  async function deactivateCoupon(id: string) {
    await apiFetch(`/admin/coupons/${id}/deactivate`, { method: 'POST', token: token(), body: JSON.stringify({}) });
    void load(query);
  }

  if (error) {
    return (
      <>
        <Nav />
        <main className="container-narrow">
          <div className="card" style={{ marginTop: '2rem' }}>
            <p className="alert-error">{error}</p>
          </div>
        </main>
      </>
    );
  }
  if (!overview) return <main className="container">جار التحميل…</main>;

  return (
    <>
      <Nav />
      <main className="container" style={{ display: 'grid', gap: '2rem' }}>
        <h1>لوحة تحكم المنصة</h1>

        <section className="grid-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <div className="card"><div className="muted small">مطاعم</div><div style={{ fontSize: '1.8rem', fontWeight: 800 }}>{overview.restaurants}</div></div>
          <div className="card"><div className="muted small">مستخدمون</div><div style={{ fontSize: '1.8rem', fontWeight: 800 }}>{overview.users}</div></div>
          {Object.entries(overview.subscriptionsByStatus).map(([status, count]) => (
            <div key={status} className="card"><div className="muted small">{status}</div><div style={{ fontSize: '1.8rem', fontWeight: 800 }}>{count}</div></div>
          ))}
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>المطاعم</h2>
          <form onSubmit={(e) => { e.preventDefault(); void load(query); }} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="بحث بالاسم أو الرابط"
              style={{ width: 260 }} />
            <button className="btn btn-ghost" style={{ padding: '0.45rem 1rem' }}>بحث</button>
          </form>
          <table className="table">
            <thead><tr><th>الاسم</th><th>المالك</th><th>الخطة</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {restaurants.map((r) => (
                <tr key={r.id}>
                  <td>{r.name} <span className="muted small">/m/{r.slug}</span></td>
                  <td>{r.owner?.email ?? '-'}</td>
                  <td>{r.subscription?.plan ?? '-'}</td>
                  <td>{r.subscription?.status ?? '-'}</td>
                  <td>
                    {r.subscription?.status === 'SUSPENDED'
                      ? <button onClick={() => void unsuspend(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--success)' }}>رفع الإيقاف</button>
                      : <button onClick={() => void suspend(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--danger)' }}>إيقاف</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>الكوبونات</h2>
          <form onSubmit={createCoupon} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })}
              placeholder="CODE" required style={{ width: 160 }} />
            <input value={couponForm.percentOff} onChange={(e) => setCouponForm({ ...couponForm, percentOff: e.target.value })}
              placeholder="نسبة الخصم %" required type="number" min="1" max="100" style={{ width: 130 }} />
            <button className="btn btn-primary" style={{ padding: '0.45rem 1rem' }}>إنشاء</button>
          </form>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
            {coupons.map((c) => (
              <li key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <strong style={{ fontFamily: 'monospace' }}>{c.code}</strong>
                <span>{c.percentOff != null ? `${c.percentOff}%` : `${c.amountOff} ج.م.`}</span>
                <span className="muted small">استخدام {c._count.redemptions}</span>
                {c.isActive
                  ? <button onClick={() => void deactivateCoupon(c.id)} className="btn btn-ghost" style={{ padding: '0.2rem 0.7rem', fontSize: '0.85rem', color: 'var(--danger)' }}>تعطيل</button>
                  : <span className="muted small">معطل</span>}
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>المستخدمون</h2>
          <table className="table">
            <thead><tr><th>البريد</th><th>الاسم</th><th>مطاعم</th><th>موثق</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.email}</td><td>{u.name}</td><td>{u.restaurants}</td><td>{u.emailVerified ? 'نعم' : 'لا'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>سجل الإجراءات</h2>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.4rem', fontSize: '0.92rem' }}>
            {audit.map((a) => (
              <li key={a.id}>
                <span className="muted">{new Date(a.createdAt).toLocaleString('ar-EG')}</span>{' '}
                {a.adminEmail} — {a.action} على {a.targetType} {a.targetId?.slice(0, 8)}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
