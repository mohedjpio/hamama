export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

/** Origin of the API, where locally stored uploads are served in dev. */
export const API_ORIGIN = API_URL.replace(/\/api\/v1\/?$/, '');

/** Uploaded media come back as relative /uploads/... paths in dev. */
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith('http') ? url : `${API_ORIGIN}${url}`;
}

export interface ApiError {
  statusCode: number;
  code: string;
  message: string;
  /** Structured extras the screen needs, e.g. the amount a table still owes. */
  details?: unknown;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw Object.assign(new Error(body?.message ?? 'Request failed'), {
      code: body?.code ?? 'HTTP_ERROR',
      status: res.status,
      details: body?.details,
    });
  }
  if (res.status === 204) return undefined as T;
  // An empty 200 is a real answer (the shift endpoints return null that way).
  const text = await res.text();
  if (!text) return null as T;
  return JSON.parse(text) as T;
}
