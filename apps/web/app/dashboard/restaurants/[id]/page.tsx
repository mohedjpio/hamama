'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Nav from '../../../../components/Nav';
import { apiFetch } from '../../../../lib/api';

interface Menu { id: string; name: string; status: string; }
interface Category { id: string; name: string; nameEn?: string; sortOrder: number; isActive: boolean; }
interface Product { id: string; name: string; basePrice: string; isAvailable: boolean; }

export default function MenuBuilderPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;

  const [menus, setMenus] = useState<Menu[]>([]);
  const [menuId, setMenuId] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [newMenu, setNewMenu] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newProduct, setNewProduct] = useState({ name: '', price: '' });
  const [qrUrl, setQrUrl] = useState('');

  const loadMenus = useCallback(async () => {
    const list = await apiFetch<Menu[]>(`/restaurants/${restaurantId}/menus`, { token: token() });
    setMenus(list);
    if (list.length && !menuId) setMenuId(list[0].id);
  }, [restaurantId, menuId]);

  const loadCategories = useCallback(async () => {
    if (!menuId) return;
    const list = await apiFetch<Category[]>(`/restaurants/${restaurantId}/menus/${menuId}/categories`, { token: token() });
    setCategories(list);
    if (list.length && !categoryId) setCategoryId(list[0].id);
  }, [restaurantId, menuId, categoryId]);

  const loadProducts = useCallback(async () => {
    if (!categoryId) return;
    setProducts(await apiFetch<Product[]>(`/restaurants/${restaurantId}/categories/${categoryId}/products`, { token: token() }));
  }, [restaurantId, categoryId]);

  useEffect(() => { void loadMenus(); }, [loadMenus]);
  useEffect(() => { void loadCategories(); }, [loadCategories]);
  useEffect(() => { void loadProducts(); }, [loadProducts]);

  async function addMenu(e: React.FormEvent) {
    e.preventDefault();
    const m = await apiFetch<Menu>(`/restaurants/${restaurantId}/menus`, {
      method: 'POST', token: token(), body: JSON.stringify({ name: newMenu }),
    });
    setNewMenu('');
    setMenuId(m.id);
    await loadMenus();
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    const c = await apiFetch<Category>(`/restaurants/${restaurantId}/menus/${menuId}/categories`, {
      method: 'POST', token: token(), body: JSON.stringify({ name: newCategory }),
    });
    setNewCategory('');
    setCategoryId(c.id);
    await loadCategories();
  }

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch(`/restaurants/${restaurantId}/categories/${categoryId}/products`, {
      method: 'POST', token: token(),
      body: JSON.stringify({ name: newProduct.name, basePrice: parseFloat(newProduct.price) }),
    });
    setNewProduct({ name: '', price: '' });
    await loadProducts();
  }

  async function toggleAvailability(p: Product) {
    await apiFetch(`/restaurants/${restaurantId}/products/${p.id}`, {
      method: 'PATCH', token: token(), body: JSON.stringify({ isAvailable: !p.isAvailable }),
    });
    await loadProducts();
  }

  async function publish() {
    await apiFetch(`/restaurants/${restaurantId}/menus/${menuId}/publish`, { method: 'POST', token: token() });
    await loadMenus();
  }

  async function unpublish() {
    await apiFetch(`/restaurants/${restaurantId}/menus/${menuId}/unpublish`, { method: 'POST', token: token() });
    await loadMenus();
  }

  async function loadQr() {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1'}/restaurants/${restaurantId}/qr`, {
      headers: { authorization: `Bearer ${token()}` },
    });
    const blob = await res.blob();
    setQrUrl(URL.createObjectURL(blob));
  }

  const currentMenu = menus.find((m) => m.id === menuId);

  return (
    <>
      <Nav />
      <main>
        <h1>محرر المنيو</h1>

        <section style={card}>
          <h2 style={h2}>المنيوهات</h2>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {menus.map((m) => (
              <button key={m.id} onClick={() => { setMenuId(m.id); setCategoryId(''); }}
                style={chip(m.id === menuId)}>
                {m.name} {m.status === 'PUBLISHED' ? '●' : ''}
              </button>
            ))}
            <form onSubmit={addMenu} style={{ display: 'flex', gap: '0.5rem' }}>
              <input value={newMenu} onChange={(e) => setNewMenu(e.target.value)} placeholder="منيو جديد" style={input} required />
              <button style={btn}>+</button>
            </form>
          </div>
          {currentMenu && (
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ color: '#93a1b0' }}>الحالة: {currentMenu.status}</span>
              {currentMenu.status === 'PUBLISHED'
                ? <button onClick={unpublish} style={btn}>إلغاء النشر</button>
                : <button onClick={publish} style={btn}>نشر</button>}
              <button onClick={loadQr} style={btn}>رمز QR</button>
            </div>
          )}
          {qrUrl && <img src={qrUrl} alt="QR" width={160} style={{ marginTop: '0.75rem', background: '#fff', borderRadius: 8 }} />}
        </section>

        {menuId && (
          <section style={card}>
            <h2 style={h2}>الأقسام</h2>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {categories.map((c) => (
                <button key={c.id} onClick={() => setCategoryId(c.id)} style={chip(c.id === categoryId)}>
                  {c.name}{!c.isActive ? ' (مخفي)' : ''}
                </button>
              ))}
              <form onSubmit={addCategory} style={{ display: 'flex', gap: '0.5rem' }}>
                <input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="قسم جديد" style={input} required />
                <button style={btn}>+</button>
              </form>
            </div>
          </section>
        )}

        {categoryId && (
          <section style={card}>
            <h2 style={h2}>المنتجات</h2>
            <ul style={{ listStyle: 'none' }}>
              {products.map((p) => (
                <li key={p.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '0.5rem 0', borderBottom: '1px solid #22303e' }}>
                  <span style={{ flex: 1, textDecoration: p.isAvailable ? 'none' : 'line-through' }}>{p.name}</span>
                  <span style={{ color: '#93a1b0' }}>{p.basePrice}</span>
                  <button onClick={() => toggleAvailability(p)} style={btn}>
                    {p.isAvailable ? 'إخفاء' : 'إظهار'}
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={addProduct} style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
              <input value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                placeholder="اسم المنتج" style={input} required />
              <input value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
                placeholder="السعر" type="number" step="0.01" min="0" style={{ ...input, width: 110 }} required />
              <button style={btn}>إضافة</button>
            </form>
          </section>
        )}
      </main>
    </>
  );
}

const card: React.CSSProperties = { background: '#131a22', borderRadius: 12, padding: '1.25rem', marginTop: '1.25rem' };
const h2: React.CSSProperties = { fontSize: '1.1rem', marginBottom: '0.75rem' };
const input: React.CSSProperties = { padding: '0.5rem', borderRadius: 8, border: '1px solid #2b3a49', background: '#0b0f14', color: '#e7edf3' };
const btn: React.CSSProperties = { padding: '0.45rem 0.9rem', borderRadius: 8, border: '1px solid #2b3a49', background: '#1b2631', color: '#e7edf3', cursor: 'pointer' };
const chip = (active: boolean): React.CSSProperties => ({
  ...btn,
  background: active ? '#e2552f' : '#1b2631',
  border: active ? '1px solid #e2552f' : '1px solid #2b3a49',
});
