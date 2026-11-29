import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import { translate } from '../../lib/i18n';
import { getServerLocale } from '../../lib/i18n/server';

export default async function Page() {
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);

  return (
    <>
      <Nav />
      <main className="container" style={{ maxWidth: 640 }}>
        <h1>{t('contact.title')}</h1>
        <p className="lead">{t('contact.sub')}</p>
        <div className="card" style={{ marginTop: '2rem', display: 'grid', gap: '1rem' }}>
          <div>
            <h3>{t('contact.email')}</h3>
            <p><a href="mailto:support@example.com">support@example.com</a></p>
          </div>
          <div>
            <h3>{t('contact.whatsapp')}</h3>
            <p className="muted" dir="ltr" style={{ textAlign: 'start' }}>+20 100 000 0000</p>
          </div>
          <div>
            <h3>{t('contact.location')}</h3>
            <p className="muted">{t('contact.locationValue')}</p>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
