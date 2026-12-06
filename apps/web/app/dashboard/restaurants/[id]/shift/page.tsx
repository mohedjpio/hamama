import { cookies } from 'next/headers';
import { API_URL } from '../../../../../lib/api';
import ShiftClient from './ShiftClient';

/**
 * The shift screen's own state is device scoped: which till is open depends on
 * the device id this browser keeps in localStorage, which the server cannot
 * read. So the shift itself still loads on the client, and the server saves
 * what it can: the cashier's name, one round trip less before the form fills.
 *
 * Deliberately partial. Do not "finish" this by mirroring the device id into a
 * cookie: this is the cash-reconciliation surface, and a device id that
 * disagrees between the cookie and localStorage could scope someone's shift to
 * the wrong device, or open the wrong one. The remaining ~60 ms is not worth
 * that class of bug on a money screen.
 */
async function getName(token: string): Promise<string | null> {
  try {
    const res = await fetch(`${API_URL}/auth/me`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { user?: { name?: string }; name?: string };
    return body.user?.name ?? body.name ?? null;
  } catch {
    return null;
  }
}

export default async function ShiftPage() {
  const token = (await cookies()).get('accessToken')?.value;
  const initialName = token ? await getName(token) : null;
  return <ShiftClient initialName={initialName} />;
}
