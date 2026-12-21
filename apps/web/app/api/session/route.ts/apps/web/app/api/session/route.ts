import { NextResponse } from 'next/server';

/**
 * Sets and clears the HttpOnly mirror of the access token.
 *
 * The token is still issued and checked by the API, which reads it from the
 * Authorization header only; this cookie exists so server components can see
 * that a session exists. It is HttpOnly so no script can read it, and Secure
 * everywhere except local development over plain HTTP.
 */
const COOKIE = 'accessToken';
const MAX_TTL_SECONDS = 60 * 60;
const MIN_TTL_SECONDS = 60;

function cookieOptions(ttlSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: ttlSeconds,
  };
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: { token?: unknown; ttlSeconds?: unknown };
  try {
    body = (await request.json()) as { token?: unknown; ttlSeconds?: unknown };
  } catch {
    return NextResponse.json({ code: 'SESSION_BODY_INVALID' }, { status: 400 });
  }
  const token = typeof body.token === 'string' ? body.token : '';
  // A JWT is a few hundred characters; anything far outside that is not one.
  if (!token || token.length > 4096) {
    return NextResponse.json({ code: 'SESSION_TOKEN_INVALID' }, { status: 400 });
  }
  const requested = typeof body.ttlSeconds === 'number' ? body.ttlSeconds : MAX_TTL_SECONDS;
  const ttl = Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, Math.floor(requested)));
  const response = NextResponse.json({ ok: true });
  response.cookies.set(COOKIE, token, cookieOptions(ttl));
  return response;
}

export async function DELETE(): Promise<NextResponse> {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(COOKIE, '', { ...cookieOptions(0), maxAge: 0 });
  return response;
}
