/**
 * The access token lives in localStorage, which the server cannot read. The
 * dashboard layout renders on the server, so it needs the token in a cookie as
 * well. This mirrors it: same value, same lifetime. The API still authenticates
 * only on the Authorization header, so a cookie-authenticated request cannot
 * exist.
 */
const COOKIE = 'accessToken';

export function mirrorTokenCookie(token: string, ttlSeconds = 900): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${COOKIE}=${token}; path=/; samesite=lax; max-age=${ttlSeconds}`;
}

export function clearTokenCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${COOKIE}=; path=/; samesite=lax; max-age=0`;
}
