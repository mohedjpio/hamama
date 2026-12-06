'use client';
import { useRef, useState } from 'react';
import { mediaUrl } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import ProductOptionsEditor, { type ProductWithOptions } from './ProductOptionsEditor';
import SpotArt from '../SpotArt';
import type { Locale } from '../../lib/i18n';

/** What the list needs of a product: its options (the editor's own type) plus the row's price, state and photos. */
export type BuilderProduct = ProductWithOptions & {
  basePrice: string; isAvailable: boolean; images: { id: string; url: string }[];
};

export type NewProduct = {
  name: string; nameEn: string; nameFr: string;
  description: string; descriptionEn: string; descriptionFr: string;
  price: string;
};

/**
 * The product list of one category: show/hide, photos, the options editor, and
 * the form that adds a product. The page keeps the data and the requests; this
 * only renders them, and holds the file inputs the photo buttons open.
 */
export default function ProductList({
  restaurantId, token, currency, locale, t,
  products, newProduct, onNewProduct, onAddProduct, onToggle, onUploadFile, onRemoveImage, onChanged, uploadingFor,
}: {
  restaurantId: string;
  token: () => string;
  currency: string;
  locale: Locale;
  t: (key: string) => string;
  products: BuilderProduct[];
  newProduct: NewProduct;
  onNewProduct: (next: NewProduct) => void;
  onAddProduct: (e: React.FormEvent) => void;
  onToggle: (p: BuilderProduct) => void;
  onUploadFile: (productId: string, file: File | undefined) => void;
  onRemoveImage: (imageId: string) => void;
  onChanged: () => void;
  uploadingFor: string;
}) {
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [optionsFor, setOptionsFor] = useState<string | null>(null);

  return (
    <>
      {products.length === 0 && (
        <div className="empty" style={{ marginTop: '0.5rem' }}><SpotArt kind="plate" /><br />{t('builder.emptyProducts')}</div>
      )}
      <ul style={{ listStyle: 'none' }}>
        {products.map((p) => (
          <li key={p.id} style={{ padding: '0.6rem 0', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <span style={{ textDecoration: p.isAvailable ? 'none' : 'line-through', color: p.isAvailable ? 'inherit' : 'var(--muted)' }}>{p.name}</span>
              <span className="leader" aria-hidden="true" />
              <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatPrice(p.basePrice, currency, locale)}</span>
              <button onClick={() => onToggle(p)} className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }}>
                {p.isAvailable ? t('builder.hide') : t('builder.show')}
              </button>
              <input
                ref={(el) => { fileInputs.current[p.id] = el; }}
                type="file" accept="image/jpeg,image/png,image/webp" hidden
                onChange={(e) => { onUploadFile(p.id, e.target.files?.[0]); e.target.value = ''; }}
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
                onChanged={onChanged} />
            )}
            {p.images.length > 0 && (
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                {p.images.map((img) => (
                  <span key={img.id} style={{ position: 'relative', display: 'inline-block' }}>
                    <img src={mediaUrl(img.url) ?? ''} alt={p.name} width={64} height={64} style={{ borderRadius: 8, objectFit: 'cover' }} />
                    <button onClick={() => onRemoveImage(img.id)} aria-label={t('builder.deleteImage')}
                      style={{ position: 'absolute', top: -6, insetInlineEnd: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: '#b3261e', color: 'var(--white)', cursor: 'pointer', lineHeight: 1 }}>×</button>
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={onAddProduct} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.5rem', marginTop: '0.9rem' }}>
        <input value={newProduct.name} onChange={(e) => onNewProduct({ ...newProduct, name: e.target.value })}
          placeholder={`${t('builder.productName')} · AR`} required />
        <input value={newProduct.nameEn} onChange={(e) => onNewProduct({ ...newProduct, nameEn: e.target.value })}
          placeholder={`${t('builder.productName')} · EN`} dir="ltr" />
        <input value={newProduct.nameFr} onChange={(e) => onNewProduct({ ...newProduct, nameFr: e.target.value })}
          placeholder={`${t('builder.productName')} · FR`} dir="ltr" />
        <input value={newProduct.description} onChange={(e) => onNewProduct({ ...newProduct, description: e.target.value })}
          placeholder={`${t('builder.description')} · AR`} />
        <input value={newProduct.descriptionEn} onChange={(e) => onNewProduct({ ...newProduct, descriptionEn: e.target.value })}
          placeholder={`${t('builder.description')} · EN`} dir="ltr" />
        <input value={newProduct.descriptionFr} onChange={(e) => onNewProduct({ ...newProduct, descriptionFr: e.target.value })}
          placeholder={`${t('builder.description')} · FR`} dir="ltr" />
        <input value={newProduct.price} onChange={(e) => onNewProduct({ ...newProduct, price: e.target.value })}
          placeholder={t('builder.price')} type="number" step="0.01" min="0" required />
        <button className="btn btn-primary" style={{ padding: '0.45rem 0.9rem', justifySelf: 'start' }}>{t('builder.addProduct')}</button>
      </form>
    </>
  );
}
