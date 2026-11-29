'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

interface Membership {
  role: string;
  restaurant: { id: string; name: string; slug: string };
}

const roleNames: Record<string, string> = { OWNER: 'مالك', MANAGER: 'مدير', STAFF: 'موظف' };

export default function DashboardPage() {
  const router = useRouter();
  const [memberships, setMemberships] = useState<Membership[]>([]);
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
      setError((err as Error).message);
    }
  }

  return (
    <>
      <Nav />
      <main className="container">
        <h1>مطاعمي</h1>
        <p className="lead">اختر مطعمًا لإدارة منيوه، أو أنشئ مطعمًا جديدًا.</p>

        <div className="grid-3" style={{ marginTop: '2rem' }}>
          {memberships.map((m) => (
            <a key={m.restaurant.id} href={`/dashboard/restaurants/${m.restaurant.id}`}
              className="card" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
              <h3>{m.restaurant.name}</h3>
              <p className="muted small" style={{ marginTop: '0.4rem' }} dir="ltr">/m/{m.restaurant.slug}</p>
              <span className="badge" style={{ marginTop: '0.8rem' }}>{roleNames[m.role] ?? m.role}</span>
            </a>
          ))}
        </div>

        <form onSubmit={createRestaurant} className="card" style={{ display: 'flex', gap: '0.6rem', marginTop: '2rem', alignItems: 'center' }}>
          <input required placeholder="اسم مطعم جديد" value={name}
            onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
          <button className="btn btn-primary">إنشاء</button>
        </form>
        {error && <p className="alert-error" style={{ marginTop: '0.75rem' }}>{error}</p>}
      </main>
    </>
  );
}
