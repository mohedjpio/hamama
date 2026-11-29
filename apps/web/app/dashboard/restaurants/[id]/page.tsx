'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Nav from '../../../../components/Nav';
import { apiFetch } from '../../../../lib/api';
import { formatPrice } from '../../../../lib/format';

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
      <main className="container">
        <h1>محرر المنيو</h1>

        <section className="card" style={{ marginTop: "1.25rem" }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>المنيوهات</h2>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {menus.map((m) => (
              <button key={m.id} onClick={() => { setMenuId(m.id); setCategoryId(''); }}
                className={'pill' + (m.id === menuId ? ' active' : '')}>
                {m.name} {m.status === 'PUBLISHED' ? '●' : ''}
              </button>
            ))}
            <form onSubmit={addMenu} style={{ display: 'flex', gap: '0.5rem' }}>
              <input value={newMenu} onChange={(e) => setNewMenu(e.target.value)} placeholder="منيو جديد" style={{ width: 180 }} required />
              <button className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>+</button>
            </form>
          </div>
          {currentMenu && (
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={currentMenu.status === 'PUBLISHED' ? 'badge' : 'muted small'}>الحالة: {currentMenu.status}</span>
              {currentMenu.status === 'PUBLISHED'
                ? <button onClick={unpublish} className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>إلغاء النشر</button>
                : <button onClick={publish} className="btn btn-primary" style={{ padding: '0.45rem 0.9rem' }}>نشر</button>}
              <button onClick={loadQr} className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>رمز QR</button>
            </div>
          )}
          {qrUrl && <img src={qrUrl} alt="QR" width={160} style={{ marginTop: '0.75rem', background: '#fff', borderRadius: 8 }} />}
        </section>

        {menuId && (
          <section className="card" style={{ marginTop: "1.25rem" }}>
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>الأقسام</h2>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {categories.map((c) => (
                <button key={c.id} onClick={() => setCategoryId(c.id)} className={'pill' + (c.id === categoryId ? ' active' : '')}>
                  {c.name}{!c.isActive ? ' (مخفي)' : ''}
                </button>
              ))}
              <form onSubmit={addCategory} style={{ display: 'flex', gap: '0.5rem' }}>
                <input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="قسم جديد" style={{ width: 180 }} required />
                <button className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>+</button>
              </form>
            </div>
          </section>
        )}

        {categoryId && (
          <section className="card" style={{ marginTop: "1.25rem" }}>
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>المنتجات</h2>
            <ul style={{ listStyle: 'none' }}>
              {products.map((p) => (
                <li key={p.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '0.6rem 0', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ textDecoration: p.isAvailable ? 'none' : 'line-through', color: p.isAvailable ? 'inherit' : 'var(--muted)' }}>{p.name}</span>
                  <span className="leader" aria-hidden="true" />
                  <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatPrice(p.basePrice, 'EGP', 'ar')}</span>
                  <button onClick={() => toggleAvailability(p)} className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }}>
                    {p.isAvailable ? 'إخفاء' : 'إظهار'}
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={addProduct} style={{ display: 'flex', gap: '0.5rem', marginTop: '0.9rem', flexWrap: 'wrap' }}>
              <input value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                placeholder="اسم المنتج" style={{ flex: 1, minWidth: 160 }} required />
              <input value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
                placeholder="السعر" type="number" step="0.01" min="0" style={{ width: 110 }} required />
              <button className="btn btn-primary" style={{ padding: '0.45rem 0.9rem' }}>إضافة</button>
            </form>
          </section>
        )}
      </main>
    </>
  );
}

