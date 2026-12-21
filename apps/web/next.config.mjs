/** @type {import('next').NextConfig} */
// T-060 security headers. The Content-Security-Policy is not here: script-src
// carries a per-request nonce, so it is built in middleware.ts and sent with
// every page response.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // HSTS: once a browser has seen this, it refuses plain HTTP to this host for
  // 180 days. includeSubDomains is deliberately left off: the apex domain may
  // serve other hostnames that are not HTTPS yet, and the flag would make them
  // unreachable.
  { key: 'Strict-Transport-Security', value: 'max-age=15552000' },
  // geolocation is allowed for our own origin only: "استخدم موقعي" on the
  // restaurant settings screen asks the browser for it. Camera and microphone
  // stay closed - nothing in the app records.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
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

