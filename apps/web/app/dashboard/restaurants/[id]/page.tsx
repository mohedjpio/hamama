'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { API_URL, apiFetch, mediaUrl } from '../../../../lib/api';
import LocationMap from '../../../../components/owner/LocationMap';
import { formatPrice } from '../../../../lib/format';
import { MENU_TEMPLATES, getTemplate } from '../../../../lib/templates';
import { TemplatePreview } from '../../../../components/menu-templates/TemplatePreview';
import ProductOptionsEditor from '../../../../components/builder/ProductOptionsEditor';
import DeliveryCard from '../../../../components/builder/DeliveryCard';
import { useI18n } from '../../../../components/I18n';
import SpotArt from '../../../../components/SpotArt';
import { HamamaFlyLoader } from '../../../../components/Brand';

interface Menu { id: string; name: string; nameEn?: string | null; nameFr?: string | null; status: string; }
interface MenuDetail extends Menu { themeId: string | null; theme: { id: string; settings: Record<string, string> } | null; }
interface Category { id: string; name: string; nameEn?: string | null; nameFr?: string | null; sortOrder: number; isActive: boolean; }
interface ProductImage { id: string; url: string; }
interface Product { id: string; name: string; nameEn?: string | null; nameFr?: string | null; basePrice: string; isAvailable: boolean; images: ProductImage[];
  variants: { id: string; name: string; price: string }[];
  modifierGroups: { group: { id: string; name: string; minSelections: number; maxSelections: number; options: { id: string; name: string; priceAdjustment: string }[] } }[]; }
interface Restaurant {
  id: string; name: string; nameEn?: string | null; nameFr?: string | null;
  description?: string | null; descriptionEn?: string | null; descriptionFr?: string | null;
  slug: string; currency?: string; timezoneOffsetMinutes?: number; timezoneSource?: 'pin' | 'manual' | null;
  latitude?: string | number | null; longitude?: string | number | null; courierDelayMinutes?: number; settings: { logoUrl: string | null; prepMinutes: number | null; openingHours?: Record<string, [string, string][]> | null } | null;
}
interface Usage { usedBytes: number; quotaBytes: number | null; }

/**
 * The offsets the picker offers, in minutes east of UTC, every half hour from
 * -12:00 to +14:00. The restaurant stores this number, not a zone name: what
 * the owner picks is exactly what every day window is cut at.
 */
const OFFSETS: number[] = Array.from({ length: (840 + 720) / 30 + 1 }, (_, i) => -720 + i * 30);

/** "GMT+2", "GMT-3:30", "GMT" - the same shape the analytics header shows. */
const gmt = (minutes: number) => {
  if (minutes === 0) return 'GMT';
  const abs = Math.abs(minutes);
  return `GMT${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : ''}`;
};

export default function MenuBuilderPage() {
  const params = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;

  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [menus, setMenus] = useState<Menu[]>([]);
  const [menuId, setMenuId] = useState('');
  const [menuDetail, setMenuDetail] = useState<MenuDetail | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const [newMenu, setNewMenu] = useState('');
  const [info, setInfo] = useState({ name: '', nameEn: '', nameFr: '', description: '', descriptionEn: '', descriptionFr: '', timezoneOffsetMinutes: 120, courierDelayMinutes: 45 });
  // The pin and where the offset came from: 'pin' when the owner accepted the
  // map's suggestion, 'manual' when he set it by hand.
  const [pin, setPin] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [offsetSource, setOffsetSource] = useState<'pin' | 'manual' | null>(null);
  const [geoMsg, setGeoMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [menuNames, setMenuNames] = useState({ nameEn: '', nameFr: '' });
  const [menuNamesMsg, setMenuNamesMsg] = useState('');
  const [newCategory, setNewCategory] = useState({ ar: '', en: '', fr: '' });
  const emptyProduct = { name: '', nameEn: '', nameFr: '', description: '', descriptionEn: '', descriptionFr: '', price: '' };
  const [newProduct, setNewProduct] = useState(emptyProduct);
  const [qrUrl, setQrUrl] = useState('');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [design, setDesign] = useState({ template: 'classic', primaryColor: '#c14e1d', backgroundColor: '#fbf7f0', textColor: '#221b13', cardColor: '#ffffff' });
  const [designMsg, setDesignMsg] = useState('');
  const [uploadingFor, setUploadingFor] = useState('');
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const loadRestaurant = useCallback(async () => {
    const r = await apiFetch<Restaurant>(`/restaurants/${restaurantId}`, { token: token() });
    setRestaurant(r);
    setPin({
      lat: r.latitude === null || r.latitude === undefined ? null : Number(r.latitude),
      lng: r.longitude === null || r.longitude === undefined ? null : Number(r.longitude),
    });
    setOffsetSource(r.timezoneSource ?? null);
    setInfo({
      name: r.name ?? '', nameEn: r.nameEn ?? '', nameFr: r.nameFr ?? '',
      description: r.description ?? '', descriptionEn: r.descriptionEn ?? '', descriptionFr: r.descriptionFr ?? '',
      timezoneOffsetMinutes: r.timezoneOffsetMinutes ?? 120,
      courierDelayMinutes: r.courierDelayMinutes ?? 45,
    });
  }, [restaurantId]);

  const loadUsage = useCallback(async () => {
    setUsage(await apiFetch<Usage>(`/restaurants/${restaurantId}/uploads/usage`, { token: token() }));
  }, [restaurantId]);

  const loadMenus = useCallback(async () => {
    const list = await apiFetch<Menu[]>(`/restaurants/${restaurantId}/menus`, { token: token() });
    setMenus(list);
    if (list.length && !menuId) setMenuId(list[0].id);
  }, [restaurantId, menuId]);

  const loadMenuDetail = useCallback(async () => {
    if (!menuId) return;
    const detail = await apiFetch<MenuDetail>(`/restaurants/${restaurantId}/menus/${menuId}`, { token: token() });
    setMenuDetail(detail);
    setMenuNames({ nameEn: detail.nameEn ?? '', nameFr: detail.nameFr ?? '' });
    const s = detail.theme?.settings ?? {};
    setDesign((d) => ({
      template: s.template ?? d.template,
      primaryColor: s.primaryColor ?? d.primaryColor,
      backgroundColor: s.backgroundColor ?? d.backgroundColor,
      textColor: s.textColor ?? d.textColor,
      cardColor: s.cardColor ?? d.cardColor,
    }));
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

  useEffect(() => { void loadRestaurant(); void loadUsage(); void loadMenus(); }, [loadRestaurant, loadUsage, loadMenus]);
  useEffect(() => { void loadMenuDetail(); }, [loadMenuDetail]);
  useEffect(() => { void loadCategories(); }, [loadCategories]);
  useEffect(() => { void loadProducts(); }, [loadProducts]);

  async function uploadFile(file: File, kind: 'product' | 'logo'): Promise<{ url: string }> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${API_URL}/restaurants/${restaurantId}/uploads?kind=${kind}`, {
      method: 'POST', headers: { authorization: `Bearer ${token()}` }, body: fd,
    });
    const body = await res.json();
    if (!res.ok) throw Object.assign(new Error(body.message ?? 'upload failed'), { code: body.code });
    return body;
  }

  async function onLogoFile(file: File | undefined) {
    if (!file) return;
    setUploadingFor('logo');
    try {
      const up = await uploadFile(file, 'logo');
      await apiFetch(`/restaurants/${restaurantId}/settings`, { method: 'PATCH', token: token(), body: JSON.stringify({ logoUrl: up.url }) });
      await loadRestaurant();
      await loadUsage();
    } catch (e) {
      const code = (e as { code?: string }).code;
      alert(code ? t(`errors.${code}`) : (e as Error).message);
    } finally { setUploadingFor(''); }
  }

  async function removeLogo() {
    await apiFetch(`/restaurants/${restaurantId}/settings`, { method: 'PATCH', token: token(), body: JSON.stringify({ logoUrl: null }) });
    await loadRestaurant();
    await loadUsage();
  }

  async function onProductFile(productId: string, file: File | undefined) {
    if (!file) return;
    setUploadingFor(productId);
    try {
      const up = await uploadFile(file, 'product');
      await apiFetch(`/restaurants/${restaurantId}/products/${productId}/images`, { token: token(), body: JSON.stringify({ url: up.url }), method: 'POST' });
      await loadProducts();
      await loadUsage();
    } catch (e) {
      const code = (e as { code?: string }).code;
      alert(code ? t(`errors.${code}`) : (e as Error).message);
    } finally { setUploadingFor(''); }
  }

  async function removeProductImage(imageId: string) {
    await apiFetch(`/restaurants/${restaurantId}/product-images/${imageId}`, { method: 'DELETE', token: token() });
    await loadProducts();
    await loadUsage();
  }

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
      method: 'POST', token: token(),
      body: JSON.stringify({
        name: newCategory.ar,
        nameEn: newCategory.en || undefined,
        nameFr: newCategory.fr || undefined,
      }),
    });
    setNewCategory({ ar: '', en: '', fr: '' });
    setCategoryId(c.id);
    await loadCategories();
  }

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch(`/restaurants/${restaurantId}/categories/${categoryId}/products`, {
      method: 'POST', token: token(),
      body: JSON.stringify({
        name: newProduct.name,
        nameEn: newProduct.nameEn || undefined,
        nameFr: newProduct.nameFr || undefined,
        description: newProduct.description || undefined,
        descriptionEn: newProduct.descriptionEn || undefined,
        descriptionFr: newProduct.descriptionFr || undefined,
        basePrice: parseFloat(newProduct.price),
      }),
    });
    setNewProduct(emptyProduct);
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

  async function saveDesign() {
    setDesignMsg('');
    const settings = { ...design };
    try {
      let themeId = menuDetail?.themeId ?? null;
      if (themeId) {
        const res = await apiFetch<{ warnings: string[] }>(`/restaurants/${restaurantId}/themes/${themeId}`, {
          method: 'PATCH', token: token(), body: JSON.stringify({ settings }),
        });
        if (res.warnings?.length) setDesignMsg(res.warnings.join(' '));
      } else {
        const created = await apiFetch<{ id: string; warnings: string[] }>(`/restaurants/${restaurantId}/themes`, {
          method: 'POST', token: token(), body: JSON.stringify({ name: t('builder.design'), settings }),
        });
        themeId = created.id;
        await apiFetch(`/restaurants/${restaurantId}/menus/${menuId}`, {
          method: 'PATCH', token: token(), body: JSON.stringify({ themeId }),
        });
        if (created.warnings?.length) setDesignMsg(created.warnings.join(' '));
      }
      await loadMenuDetail();
      if (!designMsg) setDesignMsg(t('builder.designSaved'));
    } catch (e) {
      setDesignMsg((e as Error).message);
    }
  }

  /** Saves the offset on its own, with where it came from. */
  const saveOffset = async (minutes: number, source: 'pin' | 'manual') => {
    setInfo((prev) => ({ ...prev, timezoneOffsetMinutes: minutes }));
    setOffsetSource(source);
    try {
      await apiFetch(`/restaurants/${restaurantId}`, {
        method: 'PATCH', token: token(),
        body: JSON.stringify({ timezoneOffsetMinutes: minutes, timezoneSource: source }),
      });
    } catch (err) {
      setGeoMsg(t(`errors.${(err as { code?: string }).code ?? 'GENERIC'}`));
    }
  };

  /** A dropped or dragged pin: store the point, then offer its offset. */
  const pickPoint = async (lat: number, lng: number) => {
    setPin({ lat, lng });
    try {
      await apiFetch(`/restaurants/${restaurantId}`, {
        method: 'PATCH', token: token(),
        body: JSON.stringify({ latitude: lat, longitude: lng }),
      });
    } catch (err) {
      setGeoMsg(t(`errors.${(err as { code?: string }).code ?? 'GENERIC'}`));
      return;
    }
    try {
      const sug = await apiFetch<{ offsetMinutes: number; gmtLabel: string }>(
        `/restaurants/${restaurantId}/timezone-suggestion?lat=${lat}&lng=${lng}`, { token: token() },
      );
      await saveOffset(sug.offsetMinutes, 'pin');
      setGeoMsg(t('builder.offsetSuggested').replace('{tz}', sug.gmtLabel));
    } catch {
      // The point is saved; the owner can still pick the offset by hand.
      setGeoMsg(t('builder.offsetNoSuggestion'));
    }
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) { setGeoMsg(t('builder.geoUnsupported')); return; }
    setGeoMsg(t('builder.geoLocating'));
    navigator.geolocation.getCurrentPosition(
      (pos) => void pickPoint(pos.coords.latitude, pos.coords.longitude),
      () => setGeoMsg(t('builder.geoDenied')),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  async function saveInfo(e: React.FormEvent) {
    e.preventDefault();
    setInfoMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}`, {
        method: 'PATCH', token: token(),
        body: JSON.stringify({
          name: info.name,
          nameEn: info.nameEn || undefined,
          nameFr: info.nameFr || undefined,
          description: info.description || undefined,
          descriptionEn: info.descriptionEn || undefined,
          descriptionFr: info.descriptionFr || undefined,
          timezoneOffsetMinutes: info.timezoneOffsetMinutes,
          courierDelayMinutes: Number(info.courierDelayMinutes) || undefined,
        }),
      });
      setInfoMsg(t('builder.infoSaved'));
      await loadRestaurant();
    } catch (err) {
      const code = (err as { code?: string }).code;
      setInfoMsg(t(`errors.${code ?? 'GENERIC'}`));
    }
  }

  async function saveMenuNames(e: React.FormEvent) {
    e.preventDefault();
    setMenuNamesMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/menus/${menuId}`, {
        method: 'PATCH', token: token(),
        body: JSON.stringify({ nameEn: menuNames.nameEn || undefined, nameFr: menuNames.nameFr || undefined }),
      });
      setMenuNamesMsg(t('builder.menuNamesSaved'));
      await loadMenus();
    } catch (err) {
      const code = (err as { code?: string }).code;
      setMenuNamesMsg(t(`errors.${code ?? 'GENERIC'}`));
    }
  }

  async function loadQr() {
    const res = await fetch(`${API_URL}/restaurants/${restaurantId}/qr`, {
      headers: { authorization: `Bearer ${token()}` },
    });
    const blob = await res.blob();
    setQrUrl(URL.createObjectURL(blob));
  }

  const currentMenu = menus.find((m) => m.id === menuId);
  const previewUrl = useMemo(() => {
    if (!restaurant) return '';
    const q = new URLSearchParams({
      template: design.template,
      primaryColor: design.primaryColor,
      backgroundColor: design.backgroundColor,
      textColor: design.textColor,
      cardColor: design.cardColor,
      lang: locale, // live preview follows the dashboard language
    });
    return `/m/${restaurant.slug}?${q.toString()}`;
  }, [restaurant, design, locale]);

  const logoUrl = mediaUrl(restaurant?.settings?.logoUrl);
  const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);

  return (
    <>
      <main className="container">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
          <h1>{t('builder.title')}</h1>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <a href={`/dashboard/restaurants/${restaurantId}/analytics`} className="btn btn-ghost" style={{ textDecoration: 'none' }}>
              {t('builder.analytics')}
            </a>
            <a href={`/dashboard/restaurants/${restaurantId}/orders`} className="btn btn-primary" style={{ textDecoration: 'none' }}>
              {t('orders.openOrders')}
            </a>
          </div>
        </div>
        {!restaurant && (
          <div className="muted" style={{ marginTop: '1.25rem', display: 'grid', justifyItems: 'center', gap: '0', padding: '1rem 0' }}>
            <HamamaFlyLoader width={340} />
            <span>{t('common.loading')}</span>
          </div>
        )}

        <section className="card" style={{ marginTop: "1.25rem" }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.info')}</h2>
          <form onSubmit={saveInfo} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.5rem' }}>
            <input value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })}
              placeholder={`${t('builder.restaurantName')} · AR`} required />
            <input value={info.nameEn} onChange={(e) => setInfo({ ...info, nameEn: e.target.value })}
              placeholder={`${t('builder.restaurantName')} · EN`} dir="ltr" />
            <input value={info.nameFr} onChange={(e) => setInfo({ ...info, nameFr: e.target.value })}
              placeholder={`${t('builder.restaurantName')} · FR`} dir="ltr" />
            <input value={info.description} onChange={(e) => setInfo({ ...info, description: e.target.value })}
              placeholder={`${t('builder.description')} · AR`} />
            <input value={info.descriptionEn} onChange={(e) => setInfo({ ...info, descriptionEn: e.target.value })}
              placeholder={`${t('builder.description')} · EN`} dir="ltr" />
            <input value={info.descriptionFr} onChange={(e) => setInfo({ ...info, descriptionFr: e.target.value })}
              placeholder={`${t('builder.description')} · FR`} dir="ltr" />
            <div style={{ display: 'grid', gap: '0.5rem', gridColumn: '1 / -1' }} data-testid="location-settings">
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <label className="small muted" htmlFor="tz-offset">{t('builder.timezone')}</label>
                <select id="tz-offset" dir="ltr" value={info.timezoneOffsetMinutes}
                  onChange={(e) => void saveOffset(Number(e.target.value), 'manual')}
                  title={t('builder.timezone')} aria-label={t('builder.timezone')}>
                  {OFFSETS.map((m) => <option key={m} value={m}>{gmt(m)}</option>)}
                </select>
                <button type="button" className="btn" onClick={useMyLocation}>{t('builder.useMyLocation')}</button>
                <span className="small muted" data-testid="offset-source">
                  {t('builder.offsetFrom').replace('{src}', offsetSource === 'pin'
                    ? t('builder.offsetPin')
                    : offsetSource === 'manual' ? t('builder.offsetManual') : t('builder.offsetUnset'))}
                </span>
              </div>
              {geoMsg && <p className="small" style={{ margin: 0 }} role="status">{geoMsg}</p>}
              <LocationMap latitude={pin.lat} longitude={pin.lng} onPick={(lat, lng) => void pickPoint(lat, lng)} />
            </div>
            <label className="small" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              {t('builder.courierDelayMinutes')}
              <input type="number" min={1} max={240} value={info.courierDelayMinutes}
                onChange={(e) => setInfo({ ...info, courierDelayMinutes: Number(e.target.value) })}
                dir="ltr" style={{ width: '5.5rem' }} aria-label={t('builder.courierDelayMinutes')} />
            </label>
            <button className="btn btn-primary" style={{ padding: '0.45rem 0.9rem', justifySelf: 'start' }}>{t('builder.saveInfo')}</button>
          </form>
          {infoMsg && <p className="small" style={{ marginTop: '0.6rem', color: 'var(--accent, #c14e1d)' }}>{infoMsg}</p>}
        </section>

        <section className="card" style={{ marginTop: "1.25rem" }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.menus')}</h2>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {menus.map((m) => (
              <button key={m.id} onClick={() => { setMenuId(m.id); setCategoryId(''); }}
                className={'pill' + (m.id === menuId ? ' active' : '')}>
                {m.name} {m.status === 'PUBLISHED' ? '●' : ''}
              </button>
            ))}
            <form onSubmit={addMenu} style={{ display: 'flex', gap: '0.5rem' }}>
              <input value={newMenu} onChange={(e) => setNewMenu(e.target.value)} placeholder={t('builder.newMenu')} style={{ width: 180 }} required />
              <button className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>+</button>
            </form>
          </div>
          {currentMenu && (
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={currentMenu.status === 'PUBLISHED' ? 'badge' : 'muted small'}>
                {t('builder.status')}: {currentMenu.status === 'PUBLISHED' ? t('builder.statusPublished') : t('builder.statusDraft')}
              </span>
              {currentMenu.status === 'PUBLISHED'
                ? <button onClick={unpublish} className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>{t('builder.unpublish')}</button>
                : <button onClick={publish} className="btn btn-primary" style={{ padding: '0.45rem 0.9rem' }}>{t('builder.publish')}</button>}
              <button onClick={loadQr} className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>{t('builder.qr')}</button>
            </div>
          )}
          {qrUrl && <img src={qrUrl} alt="QR" width={160} style={{ marginTop: '0.75rem', background: '#fff', borderRadius: 8 }} />}
          {currentMenu && (
            <form onSubmit={saveMenuNames} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.9rem', alignItems: 'center' }}>
              <span className="muted small">{t('builder.menuNameTranslations')}:</span>
              <input value={menuNames.nameEn} onChange={(e) => setMenuNames({ ...menuNames, nameEn: e.target.value })}
                placeholder={`${t('builder.menuName')} · EN`} dir="ltr" style={{ width: 180 }} />
              <input value={menuNames.nameFr} onChange={(e) => setMenuNames({ ...menuNames, nameFr: e.target.value })}
                placeholder={`${t('builder.menuName')} · FR`} dir="ltr" style={{ width: 180 }} />
              <button className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>{t('common.save')}</button>
              {menuNamesMsg && <span className="small" style={{ color: 'var(--accent, #c14e1d)' }}>{menuNamesMsg}</span>}
            </form>
          )}
        </section>

        {menuId && (
          <section className="card" style={{ marginTop: "1.25rem" }}>
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.categories')}</h2>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {categories.map((c) => (
                <button key={c.id} onClick={() => setCategoryId(c.id)} className={'pill' + (c.id === categoryId ? ' active' : '')}>
                  {c.name}{c.nameEn ? ` / ${c.nameEn}` : ''}{c.nameFr ? ` / ${c.nameFr}` : ''}{!c.isActive ? ` (${t('builder.hidden')})` : ''}
                </button>
              ))}
              <form onSubmit={addCategory} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <input value={newCategory.ar} onChange={(e) => setNewCategory({ ...newCategory, ar: e.target.value })}
                  placeholder={`${t('builder.newCategory')} · AR`} style={{ width: 230 }} required />
                <input value={newCategory.en} onChange={(e) => setNewCategory({ ...newCategory, en: e.target.value })}
                  placeholder={`${t('builder.newCategory')} · EN`} dir="ltr" style={{ width: 230 }} />
                <input value={newCategory.fr} onChange={(e) => setNewCategory({ ...newCategory, fr: e.target.value })}
                  placeholder={`${t('builder.newCategory')} · FR`} dir="ltr" style={{ width: 230 }} />
                <button className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>+</button>
              </form>
            </div>
          </section>
        )}

        {categoryId && (
          <section className="card" style={{ marginTop: "1.25rem" }}>
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.products')}</h2>
            {products.length === 0 && (
              <div className="empty" style={{ marginTop: '0.5rem' }}><SpotArt kind="plate" /><br />{t('builder.emptyProducts')}</div>
            )}
            <ul style={{ listStyle: 'none' }}>
              {products.map((p) => (
                <li key={p.id} style={{ padding: '0.6rem 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                    <span style={{ textDecoration: p.isAvailable ? 'none' : 'line-through', color: p.isAvailable ? 'inherit' : 'var(--muted)' }}>{p.name}</span>
                    <span className="leader" aria-hidden="true" />
                    <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatPrice(p.basePrice, restaurant?.currency ?? 'EGP', locale)}</span>
                    <button onClick={() => toggleAvailability(p)} className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }}>
                      {p.isAvailable ? t('builder.hide') : t('builder.show')}
                    </button>
                    <input
                      ref={(el) => { fileInputs.current[p.id] = el; }}
                      type="file" accept="image/jpeg,image/png,image/webp" hidden
                      onChange={(e) => { void onProductFile(p.id, e.target.files?.[0]); e.target.value = ''; }}
                    />
                    <button onClick={() => fileInputs.current[p.id]?.click()} className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }}
                      disabled={uploadingFor === p.id || p.images.length >= 3}>
                      {uploadingFor === p.id ? t('builder.uploading') : t('builder.addPhoto')}
                    </button>
                    <button onClick={() => setOptionsFor(optionsFor === p.id ? null : p.id)} className="btn btn-ghost"
                      aria-expanded={optionsFor === p.id} style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }}>
                      {t('builder.options')} {p.variants.length + p.modifierGroups.length > 0 && `(${p.variants.length + p.modifierGroups.length})`}
                    </button>
                  </div>
                  {optionsFor === p.id && (
                    <ProductOptionsEditor restaurantId={restaurantId} product={p} token={token} locale={locale}
                      onChanged={() => void loadProducts()} />
                  )}
                  {p.images.length > 0 && (
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                      {p.images.map((img) => (
                        <span key={img.id} style={{ position: 'relative', display: 'inline-block' }}>
                          <img src={mediaUrl(img.url) ?? ''} alt={p.name} width={64} height={64} style={{ borderRadius: 8, objectFit: 'cover' }} />
                          <button onClick={() => removeProductImage(img.id)} aria-label={t('builder.deleteImage')}
                            style={{ position: 'absolute', top: -6, insetInlineEnd: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: '#b3261e', color: '#fff', cursor: 'pointer', lineHeight: 1 }}>×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <form onSubmit={addProduct} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.5rem', marginTop: '0.9rem' }}>
              <input value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                placeholder={`${t('builder.productName')} · AR`}  required />
              <input value={newProduct.nameEn} onChange={(e) => setNewProduct({ ...newProduct, nameEn: e.target.value })}
                placeholder={`${t('builder.productName')} · EN`} dir="ltr"  />
              <input value={newProduct.nameFr} onChange={(e) => setNewProduct({ ...newProduct, nameFr: e.target.value })}
                placeholder={`${t('builder.productName')} · FR`} dir="ltr"  />
              <input value={newProduct.description} onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
                placeholder={`${t('builder.description')} · AR`}  />
              <input value={newProduct.descriptionEn} onChange={(e) => setNewProduct({ ...newProduct, descriptionEn: e.target.value })}
                placeholder={`${t('builder.description')} · EN`} dir="ltr"  />
              <input value={newProduct.descriptionFr} onChange={(e) => setNewProduct({ ...newProduct, descriptionFr: e.target.value })}
                placeholder={`${t('builder.description')} · FR`} dir="ltr"  />
              <input value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
                placeholder={t('builder.price')} type="number" step="0.01" min="0" required />
              <button className="btn btn-primary" style={{ padding: '0.45rem 0.9rem', justifySelf: 'start' }}>{t('builder.addProduct')}</button>
            </form>
          </section>
        )}

        <section className="card" style={{ marginTop: "1.25rem" }}>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.logo')}</h2>
          <div style={{ display: 'flex', gap: '0.9rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {logoUrl && <img src={logoUrl} alt={t('builder.logo')} width={72} height={72} style={{ borderRadius: '50%', objectFit: 'cover' }} />}
            <input
              ref={(el) => { fileInputs.current['logo'] = el; }}
              type="file" accept="image/jpeg,image/png,image/webp" hidden
              onChange={(e) => { void onLogoFile(e.target.files?.[0]); e.target.value = ''; }}
            />
            <button onClick={() => fileInputs.current['logo']?.click()} className="btn btn-primary" style={{ padding: '0.45rem 0.9rem' }} disabled={uploadingFor === 'logo'}>
              {uploadingFor === 'logo' ? t('builder.uploading') : logoUrl ? t('builder.logoChange') : t('builder.logoUpload')}
            </button>
            {logoUrl && <button onClick={removeLogo} className="btn btn-ghost" style={{ padding: '0.45rem 0.9rem' }}>{t('builder.logoRemove')}</button>}
            {usage && (
              <span className="muted small">
                {t('builder.storage')}: {mb(usage.usedBytes)} {t('builder.mb')}{usage.quotaBytes ? ` ${t('builder.storageOf')} ${mb(usage.quotaBytes)} ${t('builder.mb')}` : ''}
              </span>
            )}
          </div>
        </section>

        <DeliveryCard
          restaurantId={restaurantId}
          token={token}
          prepMinutes={restaurant?.settings?.prepMinutes ?? null}
          onPrepSaved={(minutes) => setRestaurant((r) => r ? { ...r, settings: { ...(r.settings ?? { logoUrl: null, prepMinutes: null }), prepMinutes: minutes } } : r)}
          openingHours={restaurant?.settings?.openingHours ?? null}
          onHoursSaved={(hours) => setRestaurant((r) => r ? { ...r, settings: { ...(r.settings ?? { logoUrl: null, prepMinutes: null }), openingHours: hours } } : r)}
        />

        {menuId && restaurant && (
          <section className="card" style={{ marginTop: "1.25rem" }}>
            <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.design')}</h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '0.6rem' }}>
              {MENU_TEMPLATES.map((tpl) => (
                <div key={tpl.id} role="button" tabIndex={0} aria-pressed={design.template === tpl.id}
                  onClick={() => setDesign({ ...design, template: tpl.id })}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDesign({ ...design, template: tpl.id }); } }}
                  style={{
                    border: design.template === tpl.id ? `2px solid ${getTemplate(tpl.id).accent}` : '1px solid var(--border)',
                    borderRadius: 10, padding: '0.5rem', cursor: 'pointer', textAlign: 'center',
                    background: tpl.bg, color: tpl.fg,
                  }}>
                  {/* The preview is a picture of a menu: its own buttons and links must not be reachable inside this one. */}
                  <div inert aria-hidden="true" style={{ pointerEvents: 'none' }}><TemplatePreview tpl={tpl} lang={locale} /></div>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>{locale === 'en' ? tpl.nameEn : locale === 'fr' ? (tpl.nameFr ?? tpl.nameEn) : tpl.nameAr}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', flexWrap: 'wrap' }}>
              {([
                ['primaryColor', t('builder.accentColor')],
                ['backgroundColor', t('builder.bgColor')],
                ['textColor', t('builder.textColor')],
                ['cardColor', t('builder.cardColor')],
              ] as const).map(([key, label]) => (
                <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.9rem' }}>
                  <input type="color" value={design[key]}
                    onChange={(e) => setDesign({ ...design, [key]: e.target.value })}
                    style={{ width: 36, height: 36, border: 'none', background: 'none', padding: 0, cursor: 'pointer' }} />
                  {label}
                </label>
              ))}
              <button onClick={saveDesign} className="btn btn-primary" style={{ padding: '0.45rem 1.1rem' }}>{t('builder.saveDesign')}</button>
            </div>
            {designMsg && <p className="small" style={{ marginTop: '0.6rem', color: 'var(--accent, #c14e1d)' }}>{designMsg}</p>}

            <h3 style={{ fontSize: '0.95rem', margin: '1rem 0 0.5rem' }}>{t('builder.livePreview')}</h3>
            <iframe key={previewUrl} src={previewUrl} title={t('builder.livePreview')}
              style={{ width: '100%', maxWidth: 420, height: 560, border: '1px solid var(--border)', borderRadius: 12, background: '#fff' }} />
          </section>
        )}
      </main>
    </>
  );
}
