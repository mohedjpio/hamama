/**
 * The access token lives in localStorage, which the server cannot read. A
 * server component that needs to know a session exists needs it in a cookie
 * as well, so this mirrors it: same value, same lifetime.
 *
 * The cookie is written by /api/session rather than from here, because a
 * cookie set from JavaScript cannot be HttpOnly or Secure. The API still
 * authenticates only on the Authorization header, so a cookie-authenticated
 * request cannot exist.
 */
const SESSION_ENDPOINT = '/api/session';

export async function mirrorTokenCookie(token: string, ttlSeconds = 900): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch(SESSION_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, ttlSeconds }),
      credentials: 'same-origin',
    });
  } catch {
    // The mirror is a convenience for server rendering. The session itself
    // lives in localStorage and is unaffected if this call fails.
  }
}

export async function clearTokenCookie(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch(SESSION_ENDPOINT, { method: 'DELETE', credentials: 'same-origin' });
  } catch {
    // Same as above: a failed clear cannot strand anything the API trusts.
  }
}
