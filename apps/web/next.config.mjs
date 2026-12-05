/** @type {import('next').NextConfig} */
// T-060 security headers. CSP allows inline styles/scripts because Next
// hydration injects them; connect-src must include the API origin.
const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001';
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // geolocation is allowed for our own origin only: "استخدم موقعي" on the
  // restaurant settings screen asks the browser for it. Camera and microphone
  // stay closed - nothing in the app records.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: https: ${API_ORIGIN}`,
      "font-src 'self' data:",
      `connect-src 'self' ${API_ORIGIN}`,
      "frame-ancestors 'self'",
    ].join('; '),
  },
];

const nextConfig = {
  distDir: process.env.NEXT_DIST || '.next',
  reactStrictMode: true,
  // T-0xx anti-copy hardening: never ship source maps, strip console.*
  // from the client bundle in production builds.
  productionBrowserSourceMaps: false,
  compiler: { removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false },
  // Mitigates the Next image-optimizer DoS advisories; product images are
  // served by the API/uploads or Cloudinary, not through next/image.
  images: { unoptimized: true },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
