import type { Metadata } from 'next';
import { Cairo } from 'next/font/google';
import './globals.css';

const cairo = Cairo({ subsets: ['arabic', 'latin'], weight: ['400', '600', '700', '800'] });

export const metadata: Metadata = {
  title: 'منيو SaaS - قوائم طعام رقمية للمطاعم والكافيهات',
  description:
    'أنشئ منيو رقمي احترافي لمطعمك، خصّص تصميمه، وانشره برمز QR. عربي وإنجليزي، وعملاؤك يتصفحون من المتصفح مباشرة.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={cairo.className}>
      <body>{children}</body>
    </html>
  );
}
