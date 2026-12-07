'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../components/I18n';
import { intlLocale } from '../../lib/i18n/core';
import { formatPrice } from '../../lib/format';
import PlansSection from '../../components/admin/PlansSection';
import { BrandMark } from '../../components/Brand';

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
  couriers?: number;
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

interface PlatformAdminRow {
  userId: string; email: string; name: string; since: string; totpEnabled: boolean;
  role: { id: string; name: string; permissions: string[] } | null;
}
interface RoleRow { id: string; name: string; permissions: string[]; admins: number; }
interface AdminMe { userId: string; email: string; role: { id: string; name: string } | null; permissions: string[]; knownPermissions: string[]; }
interface LogEntry {
  id: string;
  source: 'admin' | 'system';
  adminId: string | null;
  adminEmail: string | null;
  action: string;
  targetId: string | null;
  metadata: { before?: Record<string, unknown>; after?: Record<string, unknown>; reason?: string | null } | null;
  count: number;
  createdAt: string;
  updatedAt: string;
}
interface PlanRow { id: string; code: string; name: string; monthlyPrice: string; }
interface AnalyticsData {
  days: number;
  daily: Array<{ date: string; signups: number; restaurants: number; menuViews: number; qrScans: number }>;
  totals: { signups: number; restaurants: number; menuViews: number; qrScans: number };
}
interface PlatformStats {
  days: number;
  totals: {
    restaurants: number; users: number; orders: number; revenue: number;
    menuViews: number; qrScans: number; subscriptionsByStatus: Record<string, number>;
  };
  series: Array<{ date: string; orders: number; revenue: number; newRestaurants: number; newUsers: number; menuViews: number; qrScans: number }>;
  topRestaurants: Array<{ id: string; name: string; slug: string; orders: number; revenue: number }>;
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
  const [couponErr, setCouponErr] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [platform, setPlatform] = useState<PlatformStats | null>(null);
  const [admins, setAdmins] = useState<PlatformAdminRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [grantForm, setGrantForm] = useState({ email: '', roleId: '' });
  const [myUserId, setMyUserId] = useState('');
  const [totp, setTotp] = useState<{ secret: string; uri: string } | null>(null);
  const [totpCodeInput, setTotpCodeInput] = useState('');
  const [planPick, setPlanPick] = useState<Record<string, string>>({});
  const [me, setMe] = useState<AdminMe | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [logRestaurant, setLogRestaurant] = useState('');
  const [rolePerms, setRolePerms] = useState<Record<string, string[]>>({});

  const token = () => localStorage.getItem('accessToken')!;

  const load = useCallback(async (q = '') => {
    try {
      const [o, r, u, a, c, an, ad, ro, pl, ps] = await Promise.all([
        apiFetch<Overview>('/admin/overview', { token: token() }),
        apiFetch<AdminRestaurant[]>(`/admin/restaurants${q ? `?query=${encodeURIComponent(q)}` : ''}`, { token: token() }),
        apiFetch<AdminUser[]>('/admin/users', { token: token() }),
        apiFetch<AuditEntry[]>('/admin/audit-log?take=20', { token: token() }),
        apiFetch<Coupon[]>('/admin/coupons', { token: token() }),
        apiFetch<AnalyticsData>('/admin/analytics?days=14', { token: token() }),
        apiFetch<PlatformAdminRow[]>('/admin/admins', { token: token() }),
        apiFetch<RoleRow[]>('/admin/roles', { token: token() }),
        apiFetch<PlanRow[]>('/admin/plans', { token: token() }),
        apiFetch<PlatformStats>('/admin/platform-stats?days=14', { token: token() }),
      ]);
      setOverview(o); setRestaurants(r); setUsers(u); setAudit(a); setCoupons(c);
      setAnalytics(an); setAdmins(ad); setRoles(ro); setPlans(pl); setPlatform(ps);
      setRolePerms((prev) => Object.fromEntries(ro.map((x) => [x.id, prev[x.id] ?? x.permissions])));
      const me = u.find((x) => ad.some((y) => y.email === x.email) && x.email);
      const stored = localStorage.getItem('userEmail');
      if (stored) setMyUserId(ad.find((y) => y.email === stored)?.userId ?? '');
      else if (me) setMyUserId(me.id);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401) router.push('/login');
      else if (status === 403) setError(t('admin.notAdmin'));
      else setError(t('admin.loadFailed'));
    }
  }, [router, t]);

  // The console's own permissions come from the same PlatformPermission rows the
  // API's guard checks, so a tab cannot appear for an admin the endpoint would
  // refuse. /admin/me is fetched on its own: the batch below is all-or-nothing,
  // and one 403 in it must not take the permission answer down with it.
  useEffect(() => {
    if (!localStorage.getItem('accessToken')) { router.push('/login'); return; }
    void load();
    void (async () => {
      try {
        const who = await apiFetch<AdminMe>('/admin/me', { token: token() });
        setMe(who);
      } catch { /* not an admin: the batch below reports it */ }
    })();
  }, [load, router]);

  const canViewLog = !!me?.permissions.includes('restaurants.log.view');
  const canManageRoles = !!me?.permissions.includes('admins.manage');

  const loadLog = useCallback(async (restaurantId: string) => {
    if (!me?.permissions.includes('restaurants.log.view')) return;
    try {
      const rows = await apiFetch<LogEntry[]>(`/admin/restaurant-log${restaurantId ? `?restaurantId=${restaurantId}` : ''}`, { token: token() });
      setLog(rows);
    } catch { setLog([]); }
  }, [me]);

  useEffect(() => { if (canViewLog) void loadLog(logRestaurant); }, [canViewLog, logRestaurant, loadLog]);

  async function saveRole(roleId: string) {
    await apiFetch(`/admin/roles/${roleId}/permissions`, { method: 'PATCH', token: token(), body: JSON.stringify({ permissions: rolePerms[roleId] ?? [] }) });
    const who = await apiFetch<AdminMe>('/admin/me', { token: token() });
    setMe(who);
    void load(query);
  }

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
    setCouponErr('');
    if (!couponForm.code.trim()) { setCouponErr(t('errors.BAD_REQUEST')); return; }
    const pct = Number(couponForm.percentOff);
    if (!Number.isFinite(pct) || !Number.isInteger(pct) || pct < 1 || pct > 99) { setCouponErr(t('errors.COUPON_PERCENT_INVALID')); return; }
    try {
      await apiFetch('/admin/coupons', {
        method: 'POST', token: token(),
        body: JSON.stringify({ code: couponForm.code, percentOff: pct }),
      });
    } catch (err) {
      setCouponErr(t(`errors.${(err as { code?: string }).code ?? 'GENERIC'}`));
      return;
    }
    setCouponForm({ code: '', percentOff: '' });
    void load(query);
  }

  async function deactivateCoupon(id: string) {
    await apiFetch(`/admin/coupons/${id}/deactivate`, { method: 'POST', token: token(), body: JSON.stringify({}) });
    void load(query);
  }

  async function extendTrial(id: string) {
    const raw = window.prompt(t('admin.extendTrialPrompt'), '14');
    if (!raw) return;
    await apiFetch(`/admin/restaurants/${id}/extend-trial`, { method: 'POST', token: token(), body: JSON.stringify({ days: Number(raw) }) });
    void load(query);
  }

  async function changePlan(id: string) {
    const planId = planPick[id];
    if (!planId) return;
    await apiFetch(`/admin/restaurants/${id}/change-plan`, { method: 'POST', token: token(), body: JSON.stringify({ planId }) });
    void load(query);
  }

  async function activateSub(id: string) {
    await apiFetch(`/admin/restaurants/${id}/activate`, { method: 'POST', token: token(), body: JSON.stringify({}) });
    void load(query);
  }

  async function grantAdmin(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/admin/admins', { method: 'POST', token: token(), body: JSON.stringify(grantForm) });
    setGrantForm({ email: '', roleId: '' });
    void load(query);
  }

  async function revokeAdmin(userId: string) {
    await apiFetch(`/admin/admins/${userId}/revoke`, { method: 'POST', token: token(), body: JSON.stringify({}) });
    void load(query);
  }

  async function totpSetup() {
    const res = await apiFetch<{ secret: string; uri: string }>('/admin/2fa/setup', { method: 'POST', token: token(), body: JSON.stringify({}) });
    setTotp(res); setTotpCodeInput('');
  }

  async function totpEnable(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/admin/2fa/enable', { method: 'POST', token: token(), body: JSON.stringify({ code: totpCodeInput }) });
    setTotp(null); setTotpCodeInput('');
    void load(query);
  }

  async function totpDisable() {
    const code = window.prompt(t('admin.totpDisablePrompt'));
    if (!code) return;
    await apiFetch('/admin/2fa/disable', { method: 'POST', token: token(), body: JSON.stringify({ code }) });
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

  const adminLinks: { href: string; label: string }[] = [
    { href: '#stats', label: t('admin.title') },
    { href: '#restaurants', label: t('admin.restaurantsList') },
    { href: '#plans', label: t('adminPlans.title') },
    { href: '#coupons', label: t('admin.coupons') },
    { href: '#users', label: t('admin.usersList') },
    { href: '#analytics', label: t('admin.analytics') },
    { href: '#admins', label: t('admin.admins') },
    { href: '#audit', label: t('admin.auditLog') },
    ...(canViewLog ? [{ href: '#restaurant-log', label: t('admin.restaurantLog') }] : []),
  ];

  return (
    <div className="oshell">
      <aside className="oside oside-strip">
        <a href="/admin" className="oside-brand">
          <BrandMark size={34} className="brand-logo" />
          <span>{t('nav.brand')}</span>
        </a>
        <nav className="oside-nav" aria-label={t('admin.title')}>
          <p className="oside-section">{t('owner.sectionMenu')}</p>
          {adminLinks.map((l) => <a key={l.href} href={l.href} className="oside-link">{l.label}</a>)}
          <p className="oside-section">{t('owner.sectionAccount')}</p>
          <a href="/dashboard" className="oside-link">{t('owner.navRestaurants')}</a>
        </nav>
      </aside>
      <main className="omain ocontent admin-main" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '1.4rem', alignContent: 'start' }}>
        <h1 style={{ margin: '0.6rem 0 0' }}>{t('admin.title')}</h1>

        <section id="stats" className="kpi-grid">
          <div className="kpi"><div className="kpi-value">{overview.restaurants}</div><div className="kpi-label">{t('admin.restaurants')}</div></div>
          <div className="kpi"><div className="kpi-value">{overview.users}</div><div className="kpi-label">{t('admin.users')}</div></div>
          {platform && <div className="kpi"><div className="kpi-value">{platform.totals.orders}</div><div className="kpi-label">{t('admin.totalOrders')}</div></div>}
          {platform && <div className="kpi"><div className="kpi-value">{formatPrice(platform.totals.revenue, 'EGP', locale)}</div><div className="kpi-label">{t('admin.totalRevenue')}</div></div>}
          {Object.entries(overview.subscriptionsByStatus).map(([status, count]) => (
            <div key={status} className="kpi"><div className="kpi-value">{count}</div><div className="kpi-label">{subStatusKeys[status] ? t(subStatusKeys[status]) : status}</div></div>
          ))}
        </section>

        <section id="restaurants" className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.restaurantsList')}</h2>
          <form onSubmit={(e) => { e.preventDefault(); void load(query); }} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('admin.searchPlaceholder')}
              style={{ width: 260 }} />
            <button className="btn btn-ghost" style={{ padding: '0.45rem 1rem' }}>{t('common.search')}</button>
          </form>
          <div className="table-scroll"><table className="table">
            <thead><tr><th>{t('admin.name')}</th><th>{t('admin.owner')}</th><th>{t('admin.plan')}</th><th>{t('admin.couriers')}</th><th>{t('admin.status')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {restaurants.map((r) => (
                <tr key={r.id}>
                  <td>{r.name} <span className="muted small">/m/{r.slug}</span></td>
                  <td>{r.owner?.email ?? '-'}</td>
                  <td>{r.subscription?.plan ?? '-'}</td>
                  <td>{r.couriers ?? 0}</td>
                  <td>{r.subscription?.status ? (subStatusKeys[r.subscription.status] ? t(subStatusKeys[r.subscription.status]) : r.subscription.status) : '-'}</td>
                  <td style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {r.subscription?.status === 'SUSPENDED'
                      ? <button onClick={() => void unsuspend(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--success)' }}>{t('admin.unsuspend')}</button>
                      : <button onClick={() => void suspend(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--danger)' }}>{t('admin.suspend')}</button>}
                    <button onClick={() => void extendTrial(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem' }}>{t('admin.extendTrial')}</button>
                    {r.subscription?.status !== 'ACTIVE' && (
                      <button onClick={() => void activateSub(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.88rem', color: 'var(--success)' }}>{t('admin.activate')}</button>
                    )}
                    <select value={planPick[r.id] ?? ''} onChange={(e) => setPlanPick({ ...planPick, [r.id]: e.target.value })}
                      style={{ fontSize: '0.85rem', padding: '0.25rem 0.4rem', maxWidth: 130 }} aria-label={t('admin.changePlan')}>
                      <option value="">{t('admin.changePlan')}</option>
                      {plans.map((pl) => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
                    </select>
                    {planPick[r.id] && (
                      <button onClick={() => void changePlan(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.7rem', fontSize: '0.85rem' }}>{t('common.save')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>

        <PlansSection />

        <section id="coupons" className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.coupons')}</h2>
          <form onSubmit={createCoupon} noValidate style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })}
              placeholder="CODE" required style={{ width: 160 }} />
            <input value={couponForm.percentOff} onChange={(e) => setCouponForm({ ...couponForm, percentOff: e.target.value })}
              placeholder={t('admin.percentOff')} required type="number" min="1" max="99" style={{ width: 130 }} />
            <button className="btn btn-primary" style={{ padding: '0.45rem 1rem' }}>{t('common.create')}</button>
          </form>
          {couponErr && <p className="alert-error" role="alert" style={{ marginBottom: '1rem' }}>{couponErr}</p>}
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

        <section id="users" className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.usersList')}</h2>
          <div className="table-scroll"><table className="table">
            <thead><tr><th>{t('admin.email')}</th><th>{t('admin.name')}</th><th>{t('admin.restaurants')}</th><th>{t('admin.verified')}</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.email}</td><td>{u.name}</td><td>{u.restaurants}</td><td>{u.emailVerified ? t('common.yes') : t('common.no')}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>

        <section id="analytics" className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.analytics')}</h2>
          {analytics && (
            <>
              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <div><span className="muted small">{t('admin.totalSignups')}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{analytics.totals.signups}</div></div>
                <div><span className="muted small">{t('admin.totalRestaurants')}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{analytics.totals.restaurants}</div></div>
                <div><span className="muted small">{t('admin.totalMenuViews')}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{analytics.totals.menuViews}</div></div>
                <div><span className="muted small">{t('admin.totalQrScans')}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{analytics.totals.qrScans}</div></div>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90 }} role="img" aria-label={t('admin.analytics')}>
                {analytics.daily.map((d) => {
                  const max = Math.max(1, ...analytics.daily.map((x) => x.menuViews));
                  const h = Math.max(3, Math.round((d.menuViews / max) * 80));
                  return <div key={d.date} title={`${d.date}: ${d.menuViews} ${t('admin.views')}, ${d.signups} ${t('admin.signups')}`}
                    style={{ flex: 1, height: h, background: 'var(--accent)', borderRadius: '3px 3px 0 0', opacity: d.menuViews ? 0.9 : 0.25 }} />;
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }} className="muted small">
                <span>{analytics.daily[0]?.date}</span><span>{analytics.daily[analytics.daily.length - 1]?.date}</span>
              </div>
            </>
          )}
          {platform && (
            <>
              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', margin: '1.2rem 0 0.8rem' }}>
                <div><span className="muted small">{t('admin.totalOrders')}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{platform.totals.orders}</div></div>
                <div><span className="muted small">{t('admin.totalRevenue')}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{formatPrice(platform.totals.revenue, 'EGP', locale)}</div></div>
                {Object.entries(platform.totals.subscriptionsByStatus).map(([k, n]) => (
                  <div key={k}><span className="muted small">{t(subStatusKeys[k] ?? k)}</span><div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{n}</div></div>
                ))}
              </div>
              <h3 style={{ fontSize: '0.95rem', margin: '0.6rem 0' }}>{t('admin.ordersRevenuePerDay')}</h3>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 90 }} role="img" aria-label={t('admin.ordersRevenuePerDay')}>
                {platform.series.map((d) => {
                  const maxO = Math.max(1, ...platform.series.map((x) => x.orders));
                  const maxR = Math.max(1, ...platform.series.map((x) => x.revenue));
                  return (
                    <div key={d.date} title={`${d.date}: ${d.orders} ${t('admin.orders')}, ${formatPrice(d.revenue, 'EGP', locale)}`}
                      style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', gap: 1 }}>
                      <div style={{ flex: 1, height: Math.max(d.orders ? 5 : 2, Math.round((d.orders / maxO) * 80)), background: 'var(--accent)', borderRadius: '3px 3px 0 0', opacity: 0.9 }} />
                      <div style={{ flex: 1, height: Math.max(d.revenue ? 5 : 2, Math.round((d.revenue / maxR) * 80)), background: 'var(--green-600)', borderRadius: '3px 3px 0 0', opacity: 0.75 }} />
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }} className="muted small">
                <span>{platform.series[0]?.date}</span><span>{platform.series[platform.series.length - 1]?.date}</span>
              </div>
              <h3 style={{ fontSize: '0.95rem', margin: '0.9rem 0 0.4rem' }}>{t('admin.topRestaurants')}</h3>
              <div className="table-scroll"><table className="table">
                <thead><tr><th>{t('admin.restaurant')}</th><th>{t('admin.orders')}</th><th>{t('admin.totalRevenue')}</th></tr></thead>
                <tbody>
                  {platform.topRestaurants.map((r) => (
                    <tr key={r.id}><td>{r.name} <span className="muted small">/{r.slug}</span></td><td>{r.orders}</td><td>{formatPrice(r.revenue, 'EGP', locale)}</td></tr>
                  ))}
                  {platform.topRestaurants.length === 0 && <tr><td colSpan={3} className="muted small">{t('admin.noData')}</td></tr>}
                </tbody>
              </table></div>
            </>
          )}
        </section>

        <section id="admins" className="card">
          <h2 style={{ marginBottom: '1rem' }}>{t('admin.admins')}</h2>
          <form onSubmit={grantAdmin} style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input value={grantForm.email} onChange={(e) => setGrantForm({ ...grantForm, email: e.target.value })}
              placeholder={t('admin.adminEmailPlaceholder')} required type="email" style={{ width: 240 }} />
            <select aria-label={t('admin.role')} value={grantForm.roleId} onChange={(e) => setGrantForm({ ...grantForm, roleId: e.target.value })} required style={{ padding: '0.4rem' }}>
              <option value="">{t('admin.pickRole')}</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.permissions.length})</option>)}
            </select>
            <button className="btn btn-primary" style={{ padding: '0.45rem 1rem' }}>{t('admin.grantAdmin')}</button>
          </form>
          <div className="table-scroll"><table className="table">
            <thead><tr><th>{t('admin.owner')}</th><th>{t('admin.role')}</th><th>2FA</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {admins.map((a) => (
                <tr key={a.userId}>
                  <td>{a.name} <span className="muted small">{a.email}</span></td>
                  <td>{a.role?.name ?? '-'}</td>
                  <td>{a.totpEnabled ? t('admin.totpOn') : t('admin.totpOff')}</td>
                  <td>{a.userId !== myUserId && (
                    <button onClick={() => void revokeAdmin(a.userId)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem', color: 'var(--danger)' }}>{t('admin.revoke')}</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {canManageRoles && me && (
            <div style={{ marginTop: '1.2rem' }}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '1rem' }}>{t('admin.roles')}</h3>
              {roles.map((r) => (
                <div key={r.id} style={{ borderTop: '1px solid var(--border)', padding: '0.5rem 0' }}>
                  <strong>{r.name}</strong> <span className="muted small">({r.admins})</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', margin: '0.4rem 0' }}>
                    {me.knownPermissions.map((action) => (
                      <label key={action} style={{ display: 'flex', gap: '0.3rem', alignItems: 'center', fontSize: '0.85rem' }}>
                        <input type="checkbox" data-perm={`${r.name}:${action}`}
                          checked={(rolePerms[r.id] ?? []).includes(action)}
                          onChange={(e) => setRolePerms((prev) => ({
                            ...prev,
                            [r.id]: e.target.checked
                              ? [...(prev[r.id] ?? []), action]
                              : (prev[r.id] ?? []).filter((a) => a !== action),
                          }))} />
                        {action}
                      </label>
                    ))}
                  </div>
                  <button onClick={() => void saveRole(r.id)} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem' }}>{t('admin.saveRoles')}</button>
                </div>
              ))}
            </div>
          )}

          <h3 style={{ margin: '1.2rem 0 0.5rem', fontSize: '1rem' }}>{t('admin.myTwoFactor')}</h3>
          {admins.find((a) => a.userId === myUserId)?.totpEnabled ? (
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
              <span className="muted small">{t('admin.totpOn')}</span>
              <button onClick={() => void totpDisable()} className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', fontSize: '0.85rem', color: 'var(--danger)' }}>{t('admin.totpDisable')}</button>
            </div>
          ) : totp ? (
            <form onSubmit={totpEnable} style={{ display: 'grid', gap: '0.6rem', maxWidth: 460 }}>
              <p className="muted small">{t('admin.totpScanHint')}</p>
              <code style={{ display: 'block', padding: '0.6rem', background: 'var(--bg)', borderRadius: 8, wordBreak: 'break-all', fontSize: '0.85rem' }}>{totp.secret}</code>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input value={totpCodeInput} onChange={(e) => setTotpCodeInput(e.target.value)} placeholder="123456"
                  inputMode="numeric" pattern="[0-9]{6}" required style={{ width: 120 }} aria-label="2FA code" />
                <button className="btn btn-primary" style={{ padding: '0.4rem 1rem' }}>{t('admin.totpVerifyEnable')}</button>
              </div>
            </form>
          ) : (
            <button onClick={() => void totpSetup()} className="btn btn-ghost" style={{ padding: '0.4rem 1rem' }}>{t('admin.totpStartSetup')}</button>
          )}
        </section>

        {canViewLog && (
          <section id="restaurant-log" className="card" data-testid="restaurant-log">
            <h2 style={{ marginBottom: '1rem' }}>{t('admin.restaurantLog')}</h2>
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', marginBottom: '0.8rem', flexWrap: 'wrap' }}>
              <select aria-label={t('admin.restaurantLog')} value={logRestaurant} onChange={(e) => setLogRestaurant(e.target.value)} style={{ padding: '0.4rem' }}>
                <option value="">{t('admin.logAll')}</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <span className="muted small">{t('admin.logViewHint')}</span>
            </div>
            <ul style={{ listStyle: 'none', display: 'grid', gap: '0.5rem', fontSize: '0.92rem' }}>
              {log.map((e) => (
                <li key={e.id} data-source={e.source} style={{ borderBottom: '1px solid var(--border)', paddingBottom: '0.45rem' }}>
                  <span className="muted small">{new Date(e.createdAt).toLocaleString(intlLocale(locale))}</span>{' '}
                  <span className="muted small">[{e.source === 'system' ? t('admin.logSourceSystem') : t('admin.logSourceTeam')}]</span>{' '}
                  <strong>{e.action}</strong>
                  {e.adminEmail ? <> {t('admin.logBy')} {e.adminEmail}</> : null}
                  {e.count > 1 ? <span className="muted small"> ×{e.count}</span> : null}
                  {e.metadata?.before && e.metadata?.after ? (
                    <div className="muted small" style={{ fontFamily: 'monospace', direction: 'ltr', textAlign: 'start' }}>
                      {t('admin.logBefore')}: {String((e.metadata.before as Record<string, unknown>).status ?? '-')}
                      {' -> '}
                      {t('admin.logAfter')}: {String((e.metadata.after as Record<string, unknown>).status ?? '-')}
                    </div>
                  ) : null}
                </li>
              ))}
              {log.length === 0 && <li className="muted small">{t('admin.logEmpty')}</li>}
            </ul>
          </section>
        )}

        <section id="audit" className="card">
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
    </div>
  );
}
