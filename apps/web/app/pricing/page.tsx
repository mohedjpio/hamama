import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import { translate } from '../../lib/i18n';
import { getServerLocale } from '../../lib/i18n/server';

export default async function Page() {
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);

  const plans = [
    { name: t('pricing.starter'), price: t('pricing.starterPrice'), featured: false, features: t('pricing.starterFeatures').split('|') },
    { name: t('pricing.pro'), price: t('pricing.proPrice'), featured: true, features: t('pricing.proFeatures').split('|') },
  ];

  return (
    <>
      <Nav />
      <main className="container">
        <h1 className="section-title">{t('pricing.title')}</h1>
        <p className="section-sub">{t('pricing.sub')}</p>
        <div className="grid-2" style={{ maxWidth: 780, margin: '0 auto' }}>
          {plans.map((p) => (
            <div className={`card price-card ${p.featured ? 'featured' : ''}`} key={p.name}>
              {p.featured && <span className="badge">{t('pricing.featured')}</span>}
              <h3>{p.name}</h3>
              <div className="price-value">{p.price} <span>{t('pricing.perMonth')}</span></div>
              <ul className="check-list">
                {p.features.map((f) => <li key={f}>{f}</li>)}
              </ul>
              <a className={`btn ${p.featured ? 'btn-primary' : 'btn-ghost'}`} href="/register" style={{ marginTop: 'auto' }}>{t('pricing.cta')}</a>
            </div>
          ))}
        </div>
        <p className="muted small" style={{ textAlign: 'center', marginTop: '1.5rem' }}>{t('pricing.note')}</p>
      </main>
      <Footer />
    </>
  );
}
