import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import { translate } from '../../lib/i18n';
import { getServerLocale } from '../../lib/i18n/server';

export default async function Page() {
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);
  const faqs = Array.from({ length: 6 }, (_, i) => ({ q: t(`faq.q${i + 1}`), a: t(`faq.a${i + 1}`) }));

  return (
    <>
      <Nav />
      <main className="container" style={{ maxWidth: 760 }}>
        <h1>{t('faq.title')}</h1>
        <div style={{ marginTop: '2rem' }}>
          {faqs.map((f) => (
            <details className="faq" key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </main>
      <Footer />
    </>
  );
}
