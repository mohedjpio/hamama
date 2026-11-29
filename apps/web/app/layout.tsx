import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MenuSaaS - Digital menus for restaurants and cafes',
  description:
    'Create, publish, and share beautiful digital menus with QR codes. Arabic and English, no app required for your customers.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
