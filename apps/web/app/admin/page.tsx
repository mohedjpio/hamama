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
      <main className="mx-auto max-w-3xl p-6">
        <Nav />
        <p className="mt-10 rounded bg-red-50 p-4 text-red-700">{error}</p>
      </main>
    );
  }
  if (!overview) return <main className="p-6">جار التحميل…</main>;

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6">
      <Nav />
      <h1 className="text-2xl font-bold">لوحة تحكم المنصة</h1>

      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded border p-4"><div className="text-sm text-gray-500">مطاعم</div><div className="text-2xl font-bold">{overview.restaurants}</div></div>
        <div className="rounded border p-4"><div className="text-sm text-gray-500">مستخدمون</div><div className="text-2xl font-bold">{overview.users}</div></div>
        {Object.entries(overview.subscriptionsByStatus).map(([status, count]) => (
          <div key={status} className="rounded border p-4"><div className="text-sm text-gray-500">{status}</div><div className="text-2xl font-bold">{count}</div></div>
        ))}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">المطاعم</h2>
        <form onSubmit={(e) => { e.preventDefault(); void load(query); }} className="mb-3 flex gap-2">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="بحث بالاسم أو الرابط"
            className="w-64 rounded border px-3 py-1" />
          <button className="rounded bg-gray-900 px-4 py-1 text-white">بحث</button>
        </form>
        <table className="w-full text-sm">
          <thead><tr className="border-b text-right"><th>الاسم</th><th>المالك</th><th>الخطة</th><th>الحالة</th><th /></tr></thead>
          <tbody>
            {restaurants.map((r) => (
              <tr key={r.id} className="border-b">
                <td className="py-2">{r.name} <span className="text-gray-400">/m/{r.slug}</span></td>
                <td>{r.owner?.email ?? '-'}</td>
                <td>{r.subscription?.plan ?? '-'}</td>
                <td>{r.subscription?.status ?? '-'}</td>
                <td>
                  {r.subscription?.status === 'SUSPENDED'
                    ? <button onClick={() => void unsuspend(r.id)} className="rounded bg-green-600 px-3 py-1 text-white">رفع الإيقاف</button>
                    : <button onClick={() => void suspend(r.id)} className="rounded bg-red-600 px-3 py-1 text-white">إيقاف</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">الكوبونات</h2>
        <form onSubmit={createCoupon} className="mb-3 flex gap-2">
          <input value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })}
            placeholder="CODE" required className="rounded border px-3 py-1" />
          <input value={couponForm.percentOff} onChange={(e) => setCouponForm({ ...couponForm, percentOff: e.target.value })}
            placeholder="نسبة الخصم %" required type="number" min="1" max="100" className="w-32 rounded border px-3 py-1" />
          <button className="rounded bg-gray-900 px-4 py-1 text-white">إنشاء</button>
        </form>
        <ul className="space-y-1 text-sm">
          {coupons.map((c) => (
            <li key={c.id} className="flex items-center gap-3">
              <span className="font-mono">{c.code}</span>
              <span>{c.percentOff != null ? `${c.percentOff}%` : `${c.amountOff} EGP`}</span>
              <span className="text-gray-400">استخدام {c._count.redemptions}</span>
              {c.isActive
                ? <button onClick={() => void deactivateCoupon(c.id)} className="text-red-600 underline">تعطيل</button>
                : <span className="text-gray-400">معطل</span>}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">المستخدمون</h2>
        <table className="w-full text-sm">
          <thead><tr className="border-b text-right"><th>البريد</th><th>الاسم</th><th>مطاعم</th><th>موثق</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b">
                <td className="py-1">{u.email}</td><td>{u.name}</td><td>{u.restaurants}</td><td>{u.emailVerified ? 'نعم' : 'لا'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">سجل الإجراءات</h2>
        <ul className="space-y-1 text-sm">
          {audit.map((a) => (
            <li key={a.id}>
              <span className="text-gray-400">{new Date(a.createdAt).toLocaleString('ar-EG')}</span>{' '}
              {a.adminEmail} — {a.action} على {a.targetType} {a.targetId?.slice(0, 8)}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
