import { errors } from './errors';

/** Hosts that only resolve on the machine that generated the link. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

/**
 * The absolute base for public links (the menu a printed QR points at).
 *
 * In production a missing, unparseable or local base is refused: a QR on a real
 * shop that encodes localhost is worse than no QR at all. In development it
 * falls back to the local web server so the flow keeps working.
 */
export function resolvePublicBase(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.PUBLIC_WEB_BASE_URL ?? '').trim();
  const isProd = (env.NODE_ENV ?? 'development') === 'production';
  if (!raw) {
    if (isProd) throw errors.publicBaseUnconfigured();
    return 'http://localhost:3000';
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw errors.publicBaseInvalid(raw);
  }
  if (isProd) {
    const host = parsed.hostname.toLowerCase();
    if (LOCAL_HOSTS.has(host) || host.endsWith('.localhost')) throw errors.publicBaseLocal(raw);
  }
  return raw.replace(/\/$/, '');
}
