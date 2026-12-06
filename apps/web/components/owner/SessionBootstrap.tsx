'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { mirrorTokenCookie } from '../../lib/token-cookie';

/**
 * The dashboard is rendered on the server, which needs the token in a cookie.
 * A browser that still only has it in localStorage (a session that started
 * before this change, or a test that injects a token directly) lands here: we
 * move the token into the cookie and refresh, so the next request is a normal
 * server render. Nothing private is rendered before that happens.
 */
export default function SessionBootstrap() {
  const router = useRouter();
  useEffect(() => {
    let token: string | null = null;
    try { token = localStorage.getItem('accessToken'); } catch { /* private mode */ }
    if (!token) { router.replace('/login'); return; }
    mirrorTokenCookie(token);
    router.refresh();
  }, [router]);
  return <main className="container" style={{ paddingTop: '2rem' }} aria-busy="true" />;
}
