'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';
import SpotArt from '../../components/SpotArt';
import { useI18n } from '../../components/I18n';

interface Membership {
  role: string;
  restaurant: { id: string; name: string; slug: string };
}

const roleKeys: Record<string, string> = { OWNER: 'dashboard.roleOwner', MANAGER: 'dashboard.roleManager', CASHIER: 'dashboard.roleCashier', KITCHEN: 'dashboard.roleKitchen', COURIER: 'dashboard.roleCourier', STAFF: 'dashboard.roleStaff' };

export default function DashboardPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('accessToken');
    if (!token) { router.push('/login'); return; }
    apiFetch<Membership[]>('/restaurants', { token })
      .then(setMemberships)
      .catch(() => router.push('/login'));
  }, [router]);

  async function createRestaurant(e: React.FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem('accessToken')!;
    try {
      const r = await apiFetch<{ id: string }>('/restaurants', {
        method: 'POST', token, body: JSON.stringify({ name }),
      });
      router.push(`/dashboard/restaurants/${r.id}`);
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(t(`errors.${code ?? 'GENERIC'}`));
    }
  }

  return (
    <>
      <Nav />
      <main className="container">
        <h1>{t('dashboard.title')}</h1>
        <p className="lead">{t('dashboard.lead')}</p>

        <div className="grid-3" style={{ marginTop: '2rem' }}>
          {memberships === null && [0, 1, 2].map((i) => (
            <div className="card" key={i} aria-hidden="true">
              <div className="skeleton" style={{ width: '55%', height: 18 }} />
              <div className="skeleton" style={{ width: '40%', height: 12, marginTop: 12 }} />
              <div className="skeleton" style={{ width: 72, height: 22, marginTop: 16 }} />
            </div>
          ))}
          {memberships !== null && memberships.length === 0 && (
            <div className="empty" style={{ gridColumn: '1 / -1' }}><SpotArt kind="plate" /><br />{t('dashboard.empty')}</div>
          )}
          {(memberships ?? []).map((m) => (
            <a key={m.restaurant.id} href={`/dashboard/restaurants/${m.restaurant.id}${m.role === 'CASHIER' ? '/orders' : m.role === 'KITCHEN' ? '/kitchen' : m.role === 'COURIER' ? '/courier' : '/overview'}`}
              className="card" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
              <h3>{m.restaurant.name}</h3>
              <p className="muted small" style={{ marginTop: '0.4rem' }} dir="ltr">/m/{m.restaurant.slug}</p>
              <span className="badge" style={{ marginTop: '0.8rem' }}>
                {roleKeys[m.role] ? t(roleKeys[m.role]) : m.role}
              </span>
            </a>
          ))}
        </div>

        <form onSubmit={createRestaurant} className="card" style={{ display: 'flex', gap: '0.6rem', marginTop: '2rem', alignItems: 'center' }}>
          <input required placeholder={t('dashboard.newRestaurant')} value={name}
            onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
          <button className="btn btn-primary">{t('dashboard.createBtn')}</button>
        </form>
        {error && <p className="alert-error" style={{ marginTop: '0.75rem' }}>{error}</p>}
      </main>
    </>
  );
}
