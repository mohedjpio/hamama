import type { Metadata } from 'next';
import { Readex_Pro } from 'next/font/google';
import './globals.css';
import { dirOf } from '../lib/i18n';
import { getServerLocale } from '../lib/i18n/server';
import { I18nProvider } from '../components/I18n';

const readex = Readex_Pro({ subsets: ['arabic', 'latin'], weight: ['400', '500', '600'] });

export const metadata: Metadata = {
  title: 'منيو SaaS - قوائم طعام رقمية للمطاعم والكافيهات',
  description:
    'أنشئ منيو رقمي احترافي لمطعمك، خصّص تصميمه، وانشره برمز QR. عربي وإنجليزي وفرنسي، وعملاؤك يتصفحون من المتصفح مباشرة.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getServerLocale();
  return (
    <html lang={locale} dir={dirOf(locale)} className={readex.className}>
      <body>
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
