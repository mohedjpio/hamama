import type { Metadata } from 'next';
import { Readex_Pro } from 'next/font/google';
import './globals.css';

const readex = Readex_Pro({ subsets: ['arabic', 'latin'], weight: ['400', '500', '600'] });

export const metadata: Metadata = {
  title: 'منيو SaaS - قوائم طعام رقمية للمطاعم والكافيهات',
  description:
    'أنشئ منيو رقمي احترافي لمطعمك، خصّص تصميمه، وانشره برمز QR. عربي وإنجليزي، وعملاؤك يتصفحون من المتصفح مباشرة.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={readex.className}>
      <body>{children}</body>
    </html>
  );
}
