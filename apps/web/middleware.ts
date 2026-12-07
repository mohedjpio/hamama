import { NextResponse, type NextRequest } from 'next/server';

/**
 * Per-request Content Security Policy.
 *
 * The policy lives here, not in next.config.mjs, because script-src carries a
 * nonce: it has to be new for every response, and the static `headers()` block
 * cannot do that. Next reads the nonce back out of the request's CSP header
 * (server/app-render/get-script-nonce-from-header) and puts it on every inline
 * script it renders - the RSC flight payload and the bootstrap - so
 * 'unsafe-inline' is no longer needed for scripts.
 *
 * style-src keeps 'unsafe-inline': React style props and the theme CSS are
 * inline styles, and an injected style attribute cannot execute.
 */
const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001';

function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    // 'self' for our own chunks, the nonce for Next's inline bootstrap,
    // 'strict-dynamic' so the nonced bootstrap can pull in the rest.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https: ${API_ORIGIN}`,
    "font-src 'self' data:",
    `connect-src 'self' ${API_ORIGIN}`,
    "object-src 'none'",
    "base-uri 'self'",
    // The builder's live preview frames our own /m/[slug] page, so same-origin
    // framing has to stay legal; X-Frame-Options: SAMEORIGIN already says so.
    "frame-ancestors 'self'",
  ].join('; ');
}

export function middleware(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = contentSecurityPolicy(nonce);

  const headers = new Headers(req.headers);
  // The dashboard layout is a server component and has to know which section
  // the request is for, to enforce the role gate before anything renders. Next
  // does not hand a layout its child route, so the path travels as a header.
  headers.set('x-pathname', req.nextUrl.pathname);
  // Next picks the nonce up from the request's CSP header and renders it onto
  // its own inline scripts.
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Every page. Static assets (_next/static, _next/image, anything with a file
  // extension) have no inline scripts and are left alone.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};
