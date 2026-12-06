'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, mediaUrl } from '../lib/api';
import { useI18n } from './I18n';

interface ChatMsg { id: string; side: 'CUSTOMER' | 'COURIER' | 'STAFF'; body: string; at: string }
interface Thread {
  open: boolean;
  messages: ChatMsg[];
  courier?: { name: string | null; phone: string | null; photoUrl?: string | null } | null;
  muted: { customer: boolean; courier: boolean };
}

/**
 * One order's chat. The same component serves the courier, the staff board and
 * the customer: they differ only in the path it polls and whether it sends the
 * staff/courier Authorization header. Polls every 5s while it is open.
 */
export function OrderChat({ path, authToken, onClose, mutePath }: {
  path: string;
  /** Absent for the customer, whose only credential is the order's token in the path. */
  authToken?: () => string;
  onClose?: () => void;
  /** Staff only, and only for a manager and up: the endpoint to stop one side writing. */
  mutePath?: string;
}) {
  const { t, locale } = useI18n();
  const [thread, setThread] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const token = authToken ?? (() => '');

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Thread>(path, authToken ? { token: token() } : {});
      setThread(data);
      setError('');
    } catch (e) {
      const code = (e as { code?: string }).code;
      // A closed or missing thread is a normal end state, not an error banner.
      if (code === 'ORDER_NOT_FOUND') { setThread({ open: false, messages: [], muted: { customer: false, courier: false } }); return; }
      setError(t('chat.failed'));
    }
  }, [path, authToken, token, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const poll = setInterval(() => { if (!document.hidden) void load(); }, 5000);
    return () => clearInterval(poll);
  }, [load]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread?.messages.length]);

  async function toggleMute(side: 'CUSTOMER' | 'COURIER') {
    if (!mutePath || !thread) return;
    const muted = side === 'CUSTOMER' ? thread.muted.customer : thread.muted.courier;
    try {
      await apiFetch(mutePath, { method: 'PATCH', token: token(), body: JSON.stringify({ side, muted: !muted }) });
      await load();
    } catch {
      setError(t('chat.failed'));
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      await apiFetch(path, { method: 'POST', ...(authToken ? { token: token() } : {}), body: JSON.stringify({ text: body }) });
      setText('');
      await load();
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'GENERIC';
      setError(t(`chat.${code}`) !== `chat.${code}` ? t(`chat.${code}`) : t('chat.failed'));
    } finally {
      setBusy(false);
    }
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale === 'fr' ? 'fr-FR' : locale === 'en' ? 'en-US' : 'ar-EG', { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="order-chat" style={{ display: 'grid', gap: '0.4rem', marginTop: '0.6rem', border: '1px solid #00000014', borderRadius: 10, padding: '0.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: '0.85rem' }}>💬 {t('chat.title')}</strong>
        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          {thread?.courier?.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mediaUrl(thread.courier.photoUrl) ?? undefined} alt="" width={26} height={26}
              style={{ width: 26, height: 26, borderRadius: '50%', objectFit: 'cover' }} />
          )}
          {thread?.courier?.name && <span className="muted small">{thread.courier.name}</span>}
          {/* Only when he turned sharing on: his own number, tappable on a phone. */}
          {thread?.courier?.phone && (
            <a href={`tel:${thread.courier.phone.replace(/[^0-9+]/g, '')}`} dir="ltr" className="muted small"
              style={{ textDecoration: 'none' }}>{thread.courier.phone}</a>
          )}
          {onClose && <button type="button" className="btn btn-ghost" style={{ padding: '0.15rem 0.5rem' }} onClick={onClose}>{t('chat.close')}</button>}
        </div>
      </div>

      <div ref={listRef} style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: '0.3rem', padding: '0.2rem' }}>
        {thread && thread.messages.length === 0 && <p className="muted small" style={{ margin: 0 }}>{t('chat.empty')}</p>}
        {(thread?.messages ?? []).map((m) => (
          <div key={m.id} style={{
            justifySelf: m.side === 'CUSTOMER' ? 'start' : 'end',
            background: m.side === 'CUSTOMER' ? 'var(--black-08)' : m.side === 'COURIER' ? '#7c3aed14' : 'var(--accent-14)',
            borderRadius: 10, padding: '0.3rem 0.55rem', maxWidth: '85%',
          }}>
            <p style={{ margin: 0, fontSize: '0.86rem', wordBreak: 'break-word' }}>{m.body}</p>
            <span className="muted" style={{ fontSize: '0.68rem' }}>{time(m.at)}</span>
          </div>
        ))}
      </div>

      {mutePath && thread && (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          {(['CUSTOMER', 'COURIER'] as const).map((side) => {
            const muted = side === 'CUSTOMER' ? thread.muted.customer : thread.muted.courier;
            return (
              <button key={side} type="button" onClick={() => void toggleMute(side)}
                aria-pressed={muted}
                className={'btn btn-ghost' + (muted ? ' active' : '')}
                style={{
                  padding: '0.15rem 0.55rem', fontSize: '0.72rem',
                  ...(muted ? { background: '#c0392b18', borderColor: 'var(--red-55)', color: 'var(--red-600)' } : {}),
                }}>
                {muted ? '🔇' : '🔈'} {side === 'CUSTOMER' ? t('chat.muteCustomer') : t('chat.muteCourier')}
              </button>
            );
          })}
        </div>
      )}

      {thread && !thread.open ? (
        <p className="muted small" style={{ margin: 0 }}>{t('chat.closed')}</p>
      ) : (
        <form onSubmit={send} style={{ display: 'flex', gap: '0.35rem' }}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={t('chat.placeholder')}
            className="input" style={{ flex: 1, padding: '0.35rem 0.55rem', fontSize: '0.86rem' }} />
          <button className="btn btn-primary" disabled={busy || !text.trim()} style={{ padding: '0.35rem 0.8rem' }}>{t('chat.send')}</button>
        </form>
      )}
      {error && <p className="alert-error" role="alert" style={{ margin: 0, fontSize: '0.8rem' }}>{error}</p>}
    </div>
  );
}
