import type { MetadataRoute } from 'next';

const BASE = (process.env.PUBLIC_WEB_BASE_URL ?? 'http://localhost:3100').replace(/\/+$/, '');

/** The public site is open; the app behind it is not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/dashboard', '/admin', '/accept-invite', '/reset-password', '/forgot-password', '/verify-email'],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}
