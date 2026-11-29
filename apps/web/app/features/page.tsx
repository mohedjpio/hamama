import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import { translate } from '../../lib/i18n';
import { getServerLocale } from '../../lib/i18n/server';

export default async function Page() {
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);
  const items = Array.from({ length: 9 }, (_, i) => ({ t: t(`features.i${i + 1}t`), d: t(`features.i${i + 1}d`) }));

  return (
    <>
      <Nav />
      <main className="container">
        <h1>{t('features.title')}</h1>
        <p className="lead">{t('features.sub')}</p>
        <div className="grid-3" style={{ marginTop: '2.5rem' }}>
          {items.map((f) => (
            <div className="card" key={f.t}>
              <h3>{f.t}</h3>
              <p className="muted" style={{ marginTop: '0.4rem' }}>{f.d}</p>
            </div>
          ))}
        </div>
      </main>
      <Footer />
    </>
  );
}
