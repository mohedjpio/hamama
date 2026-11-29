'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Nav from '../../components/Nav';
import { apiFetch } from '../../lib/api';

interface Membership {
  role: string;
  restaurant: { id: string; name: string; slug: string };
}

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
      <main>
        <h1>مطاعمي</h1>
        <ul style={{ marginTop: '1.5rem', listStyle: 'none' }}>
          {memberships.map((m) => (
            <li key={m.restaurant.id} style={{ marginBottom: '0.75rem' }}>
              <a href={`/dashboard/restaurants/${m.restaurant.id}`} style={{ color: '#e2552f', fontSize: '1.1rem' }}>
                {m.restaurant.name}
              </a>
              <span style={{ color: '#93a1b0', marginInlineStart: '0.75rem' }}>
                /m/{m.restaurant.slug} - {m.role}
              </span>
            </li>
          ))}
        </ul>
        <form onSubmit={createRestaurant} style={{ display: 'flex', gap: '0.5rem', marginTop: '2rem' }}>
          <input required placeholder="اسم مطعم جديد" value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ padding: '0.6rem', borderRadius: 8, border: '1px solid #2b3a49', background: '#131a22', color: '#e7edf3' }} />
          <button className="cta" style={{ border: 0, cursor: 'pointer' }}>إنشاء</button>
        </form>
        {error && <p style={{ color: '#ff7a5c' }}>{error}</p>}
      </main>
    </>
  );
}
