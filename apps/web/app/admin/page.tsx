'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';
import { intlLocale } from '../../lib/i18n';
import { formatPrice } from '../../lib/format';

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

const subStatusKeys: Record<string, string> = {
  TRIAL: 'admin.sub_TRIAL', ACTIVE: 'admin.sub_ACTIVE', PAST_DUE: 'admin.sub_PAST_DUE',
  SUSPENDED: 'admin.sub_SUSPENDED', CANCELED: 'admin.sub_CANCELED', EXPIRED: 'admin.sub_EXPIRED',
};

export default function AdminPage() {
  const router = useRouter();
  const { t, locale } = useI18n();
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
      else if (status === 403) setError(t('admin.notAdmin'));
      else setError(t('admin.loadFailed'));
    }
  }, [router, t]);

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
  if (!overview) return <main className="container">{t('common.loading')}</main>;

  return (
    <>
      <Nav />
      <main className="container" style={{ display: 'grid', gap: '2rem' }}>
        <h1>{t('admin.title')}</h1>

        <section className="grid-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <div className="card"><div className="muted small">{t('admin.restaurants')}</div><div style={{ fontSize: '1.8rem', fontWeight: 800 }}>{overview.restaurants}</div></div>
          <div className="card"><div className="muted small">{t('admin.users')}</div><div style={{ fontSize: '1.8rem', fontWeight: 800 }}>{overview.users}</div></div>
          {Object.entries(overview.subscriptionsByStatus).map(([status, count]) => (
            <div key={status} className="card"><div className="muted small">{subStatusKeys[status] ? t(subStatusKeys[status]) : status}</div><div style={{ fontSize: '1.8rem', fontWeight: 800 }}>{count}</div></div>
          ))}
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.restaurantsList')}</h2>
          <form onSubmit={(e) => { e.preventDefault(); void load(query); }} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.searchPlaceholder')}
              style={{ width: 260 }} />
            <button className="btn btn-ghost" style={{ padding: '0.45rem 1rem' }}>{t('common.search')}</button>
          </form>
          <table className="table">
            <thead><tr><th>{t('admin.name')}</th><th>{t('admin.owner')}</th><th>{t('admin.plan')}</th><th>{t('admin.status')}</th><th /></tr></thead>
            <tbody>
              {restaurants.map((r) => (
                <tr key={r.id}>
                  <td>{r.name} <span className="muted small">/m/{r.slug}</span></td>
                  <td>{r.owner?.email ?? '-'}</td>
                  <td>{r.subscription?.plan ?? '-'}</td>
                  <td>{r.subscription?.status ? (subStatusKeys[r.subscription.status] ? t(subStatusKeys[r.subscription.status]) : r.subscription.status) : '-'}</td>
                  <td>
                    {r.subscription?.status === 'SUSPENDED'
                      ? <button onClick={() => void unsuspend(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--success)' }}>{t('admin.unsuspend')}</button>
                      : <button onClick={() => void suspend(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--danger)' }}>{t('admin.suspend')}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.coupons')}</h2>
          <form onSubmit={createCoupon} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })}
              placeholder="CODE" required style={{ width: 160 }} />
            <input value={couponForm.percentOff} onChange={(e) => setCouponForm({ ...couponForm, percentOff: e.target.value })}
              placeholder={t('admin.percentOff')} required type="number" min="1" max="100" style={{ width: 130 }} />
            <button className="btn btn-primary" style={{ padding: '0.45rem 1rem' }}>{t('common.create')}</button>
          </form>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.5rem' }}>
            {coupons.map((c) => (
              <li key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                <strong style={{ fontFamily: 'monospace' }}>{c.code}</strong>
                <span>{c.percentOff != null ? `${c.percentOff}%` : formatPrice(c.amountOff ?? 0, 'EGP', locale)}</span>
                <span className="muted small">{t('admin.uses')} {c._count.redemptions}</span>
                {c.isActive
                  ? <button onClick={() => void deactivateCoupon(c.id)} className="btn btn-ghost" style={{ padding: '0.2rem 0.7rem', fontSize: '0.85rem', color: 'var(--danger)' }}>{t('admin.disable')}</button>
                  : <span className="muted small">{t('admin.disabled')}</span>}
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.usersList')}</h2>
          <table className="table">
            <thead><tr><th>{t('admin.email')}</th><th>{t('admin.name')}</th><th>{t('admin.restaurants')}</th><th>{t('admin.verified')}</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.email}</td><td>{u.name}</td><td>{u.restaurants}</td><td>{u.emailVerified ? t('common.yes') : t('common.no')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.auditLog')}</h2>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.4rem', fontSize: '0.92rem' }}>
            {audit.map((a) => (
              <li key={a.id}>
                <span className="muted">{new Date(a.createdAt).toLocaleString(intlLocale(locale))}</span>{' '}
                {a.adminEmail} - {a.action} {t('admin.auditOn')} {a.targetType} {a.targetId?.slice(0, 8)}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}
