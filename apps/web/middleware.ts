import { NextResponse, type NextRequest } from 'next/server';

/**
 * The dashboard layout is a server component and has to know which section the
 * request is for, to enforce the role gate before anything renders. Next does
 * not hand a layout its child route, so the path travels as a request header.
 */
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set('x-pathname', req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: '/dashboard/restaurants/:path*' };
