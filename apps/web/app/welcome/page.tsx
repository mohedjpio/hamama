import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import TypingText from '../../components/TypingText';
import DishTyper from '../../components/DishTyper';
import SoulBackdrop from '../../components/SoulBackdrop';
import Aurora from '../../components/Aurora';
import Ticker from '../../components/Ticker';
import Reveal from '../../components/Reveal';
import Spotlight from '../../components/Spotlight';
import Tilt from '../../components/Tilt';
import ScrollProgress from '../../components/ScrollProgress';
import Magnetic from '../../components/Magnetic';
import SplitTitle from '../../components/SplitTitle';
import FloatChips from '../../components/FloatChips';
import CountUp from '../../components/CountUp';
import { translate } from '../../lib/i18n';
import { getServerLocale } from '../../lib/i18n/server';

const ICONS = [
  'M4 6h16M4 12h10M4 18h14',
  'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM20 17v3h-3',
  'M12 3v18M3 12h18',
];

export default async function LandingPage() {
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);

  const features = [1, 2, 3].map((i) => ({ title: t(`home.f${i}t`), text: t(`home.f${i}d`), icon: ICONS[i - 1] }));
  const steps = [1, 2, 3].map((i) => ({ title: t(`home.s${i}t`), text: t(`home.s${i}d`) }));
  const names = t('home.mockItems').split('|');
  const prices = t('home.mockPrices').split('|');
  const tickerWords = t('home.tickerWords').split('|');
  const typingPhrases = t('home.typingPhrases').split('|');
  const statNums = t('home.statNums').split('|').map(Number);
  const statLabels = t('home.statLabels').split('|');
  const mockPairs = names.map((n, i) => ({ name: n, price: `${prices[i]} ${t('home.mockCurrency')}` }));

  return (
    <>
      <ScrollProgress />
      <Nav />
      <main className="container">
        <section className="hero has-soul">
          <Aurora />
          <SoulBackdrop variant="hero" parallax={34} />
          <FloatChips />
          <div>
            <p className="hero-eyebrow">{t('home.eyebrow')}</p>
            <h1 className="hero-h1">
              {t('home.titlePrefix')}{' '}
              <TypingText phrases={typingPhrases} locale={locale} className="hero-typing" />
            </h1>
            <p className="lead">{t('home.lead')}</p>
            <p className="hero-tagline">{t('nav.tagline')}</p>
            <div className="hero-actions">
              <Magnetic><a className="btn btn-primary btn-shine" href="/register">{t('home.ctaStart')}</a></Magnetic>
              <Magnetic><a className="btn btn-ghost" href="/pricing">{t('home.ctaPricing')}</a></Magnetic>
            </div>
          </div>
          <Tilt className="tilt-wrap">
          <div className="menu-mock" aria-hidden="true">
            <div className="menu-mock-head">
              <strong>{t('home.mockRestaurant')}</strong>
              <div className="muted small">{t('home.mockMenu')}</div>
            </div>
            <DishTyper items={mockPairs} priceClass="menu-mock-price" locale={locale} />
          </div>
          </Tilt>
        </section>

        <Ticker items={tickerWords} />

        <section className="stats">
          {statNums.map((n, i) => (
            <Reveal delay={i * 100} key={statLabels[i]}>
              <div className="stat">
                <div className="stat-num"><CountUp value={n} locale={locale} durationMs={1400} /></div>
                <div className="muted">{statLabels[i]}</div>
              </div>
            </Reveal>
          ))}
        </section>

        <section className="section section-tone has-soul">
          <SoulBackdrop variant="section" />
          <SplitTitle className="section-title" text={t('home.featuresTitle')} />
          <p className="section-sub">{t('home.featuresSub')}</p>
          <div className="grid-3">
            {features.map((f, i) => (
              <Reveal delay={i * 110} key={f.title}>
              <Spotlight className="card spot-card">
                <span className="icon-chip">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={f.icon} /></svg>
                </span>
                <h3>{f.title}</h3>
                <p className="muted" style={{ marginTop: '0.4rem' }}>{f.text}</p>
              </Spotlight>
              </Reveal>
            ))}
          </div>
        </section>

        <section className="section section-dots">
          <SplitTitle className="section-title" text={t('home.howTitle')} />
          <p className="section-sub">{t('home.howSub')}</p>
          <div className="steps">
            {steps.map((s, i) => (
              <Reveal delay={i * 120} key={s.title}>
              <div className="step card">
                <h3>{s.title}</h3>
                <p className="muted" style={{ marginTop: '0.4rem' }}>{s.text}</p>
              </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section className="section" style={{ textAlign: 'center' }}>
          <Reveal>
          <div className="card card-lift cta-final" style={{ padding: '2.5rem' }}>
            <SplitTitle text={t('home.finalTitle')} />
            <p className="muted" style={{ margin: '0.6rem 0 1.5rem' }}>{t('home.finalText')}</p>
            <Magnetic strength={0.25}><a className="btn btn-primary btn-shine" href="/register">{t('home.ctaStart')}</a></Magnetic>
          </div>
          </Reveal>
        </section>
      </main>
      <Footer />
    </>
  );
}
