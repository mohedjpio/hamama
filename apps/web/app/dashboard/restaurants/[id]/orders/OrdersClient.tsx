'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { API_URL, apiFetch, mediaUrl } from '../../../../../lib/api';
import Receipt from '../../../../../components/owner/Receipt';
import EditOrderSheet from '../../../../../components/owner/EditOrderSheet';
import { NoEditPassword, PasswordPrompt, useEditPasswordSet } from '../../../../../components/owner/EditPasswordUi';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import { getDeviceId } from '../../../../../lib/device';
import { waitForPrintReady } from '../../../../../lib/print-ready';
import TablesBoard from './TablesBoard';
import { OrderChat } from '../../../../../components/OrderChat';
import CourierEditor from '../../../../../components/orders/CourierEditor';
import DiscountSheet from '../../../../../components/orders/DiscountSheet';
import OrderCard, { COLLECT_METHODS } from '../../../../../components/orders/OrderCard';
import type { CourierAccount, Order, Status } from '../../../../../components/orders/types';

const STATUSES: Status[] = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];





export default function OrdersClient({ initialOrders, initialRole }: {
  initialOrders: Order[] | null;
  initialRole: string | null;
}) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;

  useEffect(() => {
    void (async () => {
      try {
        const mine = await apiFetch<{ role: string; restaurant: { id: string } }[]>('/restaurants', { token: token() });
        const here = mine.find((m) => m.restaurant.id === restaurantId);
        setCanMute(here?.role === 'OWNER' || here?.role === 'MANAGER');
        setRole(here?.role ?? null);
      } catch { setCanMute(false); }
    })();
  }, [restaurantId]);

  // Server-rendered first paint; the effects below refetch as they always did.
  const [orders, setOrders] = useState<Order[] | null>(initialOrders);
  const [role, setRole] = useState<string | null>(initialRole);
  const isCashier = role === 'CASHIER';
  // Cashier and manager type the edit password to cancel or edit; the owner does not.
  const needsEditPw = role === 'CASHIER' || role === 'MANAGER';
  // Counter orders: cashier and up (the API refuses kitchen and courier).
  const canCreateOrder = role === 'CASHIER' || role === 'MANAGER' || role === 'OWNER';
  const [mine, setMine] = useState<{ totalCollected: number; currency: string; methods: { method: string; count: number; amount: number }[] } | null>(null);
  const loadMine = useCallback(async () => {
    try { setMine(await apiFetch(`/restaurants/${restaurantId}/reports/my-collected`, { token: token() })); } catch { /* not a cashier */ }
  }, [restaurantId]);
  useEffect(() => { if (isCashier) void loadMine(); }, [isCashier, loadMine, orders]);
  const [couriers, setCouriers] = useState<CourierAccount[]>([]);
  // Muting one side of a thread is a manager-and-up action; the API refuses the rest.
  const [canMute, setCanMute] = useState(false);
  const [filter, setFilter] = useState<Status | 'ALL'>('ALL');
  // Hide old orders from the board only (nothing is deleted). Remembered on this device; the default shows everything.
  const [maxAge, setMaxAge] = useState<'all' | '2h' | '6h' | 'today'>('all');
  useEffect(() => {
    const v = localStorage.getItem(`board_age_${restaurantId}`);
    if (v === '2h' || v === '6h' || v === 'today') setMaxAge(v);
  }, [restaurantId]);
  const pickAge = (v: 'all' | '2h' | '6h' | 'today') => { setMaxAge(v); localStorage.setItem(`board_age_${restaurantId}`, v); };
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  // Two views of one till screen: the order board, and the floor.
  const [view, setView] = useState<'orders' | 'tables'>('orders');
  const [payFor, setPayFor] = useState<Record<string, typeof COLLECT_METHODS[number]>>({});
  // Cancelling is an edit: a cashier types the restaurant's edit password first.
  const [cancelFor, setCancelFor] = useState<Order | null>(null);
  const [cancelPw, setCancelPw] = useState('');
  const [cancelErr, setCancelErr] = useState('');
  const cancelInput = useRef<HTMLInputElement>(null);
  const [cancelNoPw, setCancelNoPw] = useState(false);
  const pwSet = useEditPasswordSet(restaurantId, role, token);
  const cancelMissing = cancelNoPw || (needsEditPw && pwSet === false);
  // Editing an order (all fields) and the reprint offer after a saved edit.
  const [editFor, setEditFor] = useState<Order | null>(null);
  // A discount is an edit of the order's money: the same password gate as editing.
  const [discountFor, setDiscountFor] = useState<Order | null>(null);
  const [reprintFor, setReprintFor] = useState<Order | null>(null);
  const printedIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    try { printedIds.current = new Set(JSON.parse(localStorage.getItem(`printed_${restaurantId}`) ?? '[]')); } catch { /* private mode */ }
  }, [restaurantId]);
  const markPrinted = (id: string) => {
    printedIds.current.add(id);
    try { localStorage.setItem(`printed_${restaurantId}`, JSON.stringify([...printedIds.current].slice(-200))); } catch { /* private mode */ }
  };
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState('');
  // ids that arrived after the first load of the current filter: they slide in highlighted
  const known = useRef<{ filter: string; ids: Set<string> } | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const q = filter === 'ALL' ? '' : `?status=${filter}`;
      const data = await apiFetch<Order[]>(`/restaurants/${restaurantId}/orders${q}`, { token: token() });
      const prev = known.current;
      if (prev && prev.filter === filter) {
        const added = data.filter((o) => !prev.ids.has(o.id)).map((o) => o.id);
        if (added.length) setFresh((f) => new Set([...f, ...added]));
      } else {
        setFresh(new Set());
      }
      known.current = { filter, ids: new Set(data.map((o) => o.id)) };
      setOrders(data);
      setError('');
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401) { router.replace('/login'); return; }
      setError((e as Error).message);
    }
  }, [filter, restaurantId, router]);

  useEffect(() => { void load(); }, [load]);
  // Courier accounts for the assignment picker; a restaurant without any just keeps the free-text fields.
  useEffect(() => {
    apiFetch<CourierAccount[]>(`/restaurants/${restaurantId}/couriers`, { token: token() })
      .then((list) => setCouriers(list))
      .catch(() => setCouriers([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);
  // Printing: one job per order, the same whether the cashier pressed Print or
  // the courier's delivered event arrived. One at a time, in order, because the
  // browser's print dialog blocks until it closes.
  const [restName, setRestName] = useState('');
  const [restLogo, setRestLogo] = useState<string | null>(null);
  const [pendingPrints, setPendingPrints] = useState<Order[]>([]);
  const [printing, setPrinting] = useState<Order | null>(null);
  const [autoPrint, setAutoPrint] = useState(true);
  const [draining, setDraining] = useState(false);
  // Auto-print is a restaurant setting; the queue itself lives on the server and any
  // open dashboard page prints it, so the board only shows what is waiting or failed.
  const [printerState, setPrinterState] = useState<{ waiting: number; failed: number } | null>(null);
  useEffect(() => {
    const loadPrinters = () => apiFetch<{ autoPrint: boolean; waiting: number; failed: number }>(`/restaurants/${restaurantId}/print/queue`, { token: token() })
      .then((r) => {
        if (!r) return;
        setAutoPrint(r.autoPrint);
        setPrinterState({ waiting: r.waiting, failed: r.failed });
      })
      .catch(() => { /* keeps the default: on */ });
    void loadPrinters();
    // The slip carries the tenant's own name and logo. These used to sit after the
    // return below, so they never ran and every slip printed nameless.
    apiFetch<{ restaurant: { id: string; name: string } }[]>('/restaurants', { token: token() })
      .then((list) => { const r = list.find((m) => m.restaurant.id === restaurantId); if (r) setRestName(r.restaurant.name); })
      .catch(() => { /* the slip prints without a header name */ });
    apiFetch<{ settings?: { logoUrl: string | null } | null }>(`/restaurants/${restaurantId}`, { token: token() })
      .then((r) => setRestLogo(mediaUrl(r?.settings?.logoUrl ?? null)))
      .catch(() => { /* the slip prints without a logo */ });
    const id = setInterval(() => { if (!document.hidden) void loadPrinters(); }, 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);
  const enqueuePrint = (o: Order) => setPendingPrints((p) => (p.some((x) => x.id === o.id) ? p : [...p, o]));
  const toggleAutoPrint = () => {
    const next = !autoPrint;
    setAutoPrint(next);
    apiFetch(`/restaurants/${restaurantId}/settings/auto-print`, { method: 'PATCH', token: token(), body: JSON.stringify({ autoPrint: next }) })
      .catch(() => setAutoPrint(!next));
  };
  useEffect(() => {
    if (!(autoPrint || draining) || printing || pendingPrints.length === 0) return;
    setPrinting(pendingPrints[0]);
    markPrinted(pendingPrints[0].id);
    setPendingPrints((p) => p.slice(1));
  }, [autoPrint, draining, printing, pendingPrints]);
  useEffect(() => {
    if (!printing) return;
    let cancelled = false;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    // A thermal roll has no fixed length, so the page is sized from the slip itself:
    // 80mm wide, exactly as tall as the rendered receipt plus the 2mm page margins.
    // Measuring waits for the fonts (the height is the text's) and for the page's
    // entrance animation to be neutralised, so a print pressed the instant the
    // page loads is the same slip as one pressed a minute later.
    const pageStyle = document.createElement('style');
    let kick: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const root = document.querySelector('.receipt-root') as HTMLElement | null;
      await waitForPrintReady(root);
      if (cancelled) return;
      if (root) {
        root.classList.add('receipt-measure');
        const slipMm = root.getBoundingClientRect().height / (96 / 25.4);
        root.classList.remove('receipt-measure');
        pageStyle.textContent = `@page { size: 80mm ${Math.ceil(slipMm) + 4}mm; margin: 2mm; }`;
        document.head.appendChild(pageStyle);
      }
      kick = setTimeout(() => window.print(), 60);
    })();
    const guard = setTimeout(done, 30000);
    return () => {
      cancelled = true;
      window.removeEventListener('afterprint', done);
      if (kick) clearTimeout(kick);
      clearTimeout(guard);
      pageStyle.remove();
    };
  }, [printing]);
  useEffect(() => { if (draining && !printing && pendingPrints.length === 0) setDraining(false); }, [draining, printing, pendingPrints]);

  // Live order push: SSE stream (fetch reader, since EventSource cannot send
  // the Authorization header). On a new order: chime, toast, reload. The 20s
  // poll below stays as the fallback if the stream drops.
  useEffect(() => {
    const ctrl = new AbortController();
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    const chime = () => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const notes = [880, 1174.66];
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine'; osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
          gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.5);
          osc.connect(gain).connect(ctx.destination);
          osc.start(ctx.currentTime + i * 0.18); osc.stop(ctx.currentTime + i * 0.18 + 0.55);
        });
        setTimeout(() => void ctx.close(), 1500);
      } catch { /* audio blocked until a user gesture - toast still shows */ }
    };
    (async () => {
      try {
        const res = await fetch(`${API_URL}/restaurants/${restaurantId}/orders/stream`, {
          headers: { authorization: `Bearer ${token()}` }, signal: ctrl.signal,
        });
        if (!res.ok || !res.body) return;
        setLive(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let sep: number;
          while ((sep = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, sep); buf = buf.slice(sep + 2);
            const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            const isNew = chunk.includes('event: new-order');
            const isStatus = chunk.includes('event: order-status');
            if (!isNew && !isStatus) continue;
            try {
              const evt = JSON.parse(dataLine.slice(5).trim()) as { orderId?: string; orderNumber?: number; customerName?: string; status?: Status };
              if (!evt.orderNumber) continue;
              let text = '';
              if (isNew) text = `${t('orders.newOrderFrom')} ${evt.customerName ?? ''} · #${evt.orderNumber}`.trim();
              else if (evt.status === 'READY') text = `${t('orders.orderReady')} · #${evt.orderNumber}`;
              else if (evt.status === 'COMPLETED') text = `${t('orders.deliveredToast')} · #${evt.orderNumber}`;
              if (text) {
                chime();
                setToast(text);
                clearTimeout(toastTimer);
                toastTimer = setTimeout(() => setToast(''), 8000);
              }
              // The courier finished the order: queue the check, same job as the Print button.
              if (evt.status === 'COMPLETED' && evt.orderId) {
                try {
                  // Printing moved to the app shell (PrintRunner): it leases the server's job on any
                  // open dashboard page, so this page must not print the same check a second time.
                } catch { /* the order stays printable from its card */ }
              }
              void load();
            } catch { /* malformed event - ignore */ }
          }
        }
      } catch { /* aborted on unmount, or stream failed - polling covers us */ }
      finally { setLive(false); }
    })();
    return () => { ctrl.abort(); clearTimeout(toastTimer); };
  }, [restaurantId]);

  // Poll for new orders every 20s; paused when the tab is hidden.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void load(); }, 20000);
    return () => clearInterval(id);
  }, [load]);

  // Taking the money: the only way a counter order gets delivered, so a walk-in
  // never sits undelivered. A pickup order completes in this same call.
  const collect = async (order: Order, method: string) => {
    setBusyId(order.id);
    setError('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/collect`, {
        // The till is the drawer: the server moves a table order to the shift open on this device.
        method: 'POST', token: token(), body: JSON.stringify({ collectedMethod: method, deviceId: getDeviceId() }),
      });
      await load();
    } catch (e) {
      setError(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    } finally {
      setBusyId('');
    }
  };

  const act = async (order: Order, to: Status, editPassword?: string) => {
    setBusyId(order.id);
    setError('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/status`, {
        method: 'PATCH', token: token(),
        body: JSON.stringify({ status: to, ...(editPassword ? { editPassword } : {}) }),
      });
      setCancelFor(null);
      setCancelPw('');
      setCancelErr('');
      await load();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (editPassword && code === 'EDIT_PASSWORD_INVALID') {
        // Inside the sheet: the page-level error sits behind the overlay.
        setCancelErr(t('orders.cancelPwWrong'));
        setCancelPw('');
        setTimeout(() => cancelInput.current?.focus(), 0);
      } else if (editPassword && code === 'EDIT_PASSWORD_NOT_SET') {
        setCancelNoPw(true);
      } else if (code === 'EDIT_PASSWORD_REQUIRED' || code === 'EDIT_PASSWORD_INVALID' || code === 'EDIT_PASSWORD_NOT_SET') {
        setError(t(`errors.${code}`));
      } else {
        setError(t(`errors.${code ?? 'GENERIC'}`));
      }
    } finally {
      setBusyId('');
    }
  };

  /** A cashier's cancel goes through the password sheet; everyone above cancels directly. */
  const askCancel = (order: Order) => {
    if (needsEditPw) { setCancelPw(''); setCancelErr(''); setCancelFor(order); return; }
    void act(order, 'CANCELLED');
  };

  // Newest actionable first: NEW on top, then by time; done/cancelled sink.
  const cutoff = (() => {
    if (maxAge === 'all') return 0;
    if (maxAge === 'today') { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
    return Date.now() - (maxAge === '2h' ? 2 : 6) * 3600000;
  })();
  const shownOrders = (orders ?? []).filter((o) => new Date(o.createdAt).getTime() >= cutoff);
  const hiddenOld = (orders ?? []).length - shownOrders.length;
  const sorted = [...shownOrders].sort((a, b) => {
    const rank = (s: Status) => (s === 'NEW' ? 0 : s === 'COMPLETED' || s === 'CANCELLED' ? 2 : 1);
    return rank(a.status) - rank(b.status) || b.createdAt.localeCompare(a.createdAt);
  });
  const newCount = (orders ?? []).filter((o) => o.status === 'NEW').length;

  return (
    <>
      {discountFor && (
        <DiscountSheet restaurantId={restaurantId} order={discountFor} role={role} token={token}
          onClose={() => setDiscountFor(null)} onSaved={load} />
      )}
      {editFor && (
        <EditOrderSheet restaurantId={restaurantId} order={editFor as never} role={role} couriers={couriers} token={token}
          onClose={() => setEditFor(null)}
          onSaved={(saved) => {
            setEditFor(null);
            void load();
            if (printedIds.current.has(saved.id)) setReprintFor(saved as unknown as Order);
          }} />
      )}
      {reprintFor && (
        <div role="dialog" aria-modal="true" aria-label={t('orders.editReprintTitle')}
          style={{ position: 'fixed', inset: 0, background: '#0008', zIndex: 80, display: 'grid', placeItems: 'center', padding: '1rem' }}>
          <div className="card" style={{ padding: '1.1rem', maxWidth: 380, width: '100%' }} data-testid="edit-reprint">
            <strong style={{ fontSize: '1.05rem' }}>{t('orders.editReprintTitle')} #{reprintFor.orderNumber}</strong>
            <p className="muted small" style={{ margin: '0.4rem 0 0.8rem' }}>{t('orders.editReprintLead')}</p>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setReprintFor(null)}>{t('orders.editNoReprint')}</button>
              <button type="button" className="btn btn-primary" onClick={() => { enqueuePrint(reprintFor); setReprintFor(null); }}>🖨 {t('orders.editReprint')}</button>
            </div>
          </div>
        </div>
      )}
      {cancelFor && (
        <div role="dialog" aria-modal="true" aria-label={t('orders.cancelPwTitle')}
          style={{ position: 'fixed', inset: 0, background: '#291f27aa', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: '1rem' }}>
          <div className="card" style={{ padding: '1.1rem', maxWidth: 380, width: '100%' }} data-testid="cancel-password">
            <strong style={{ fontSize: '1.05rem' }}>{t('orders.cancelPwTitle')}</strong>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: '0.15rem' }}>#{cancelFor.orderNumber}</div>
            <p className="muted small" style={{ margin: '0.3rem 0 0.7rem' }}>{t('orders.cancelPwLead')}</p>
            {cancelMissing ? <NoEditPassword restaurantId={restaurantId} role={role} /> : (<>
            <input className="input" style={{ width: '100%' }} dir="ltr" type="password" maxLength={64} autoFocus ref={cancelInput}
              aria-invalid={!!cancelErr}
              value={cancelPw} onChange={(e) => { setCancelPw(e.target.value); if (cancelErr) setCancelErr(''); }} aria-label={t('orders.cancelPw')}
              onKeyDown={(e) => { if (e.key === 'Enter' && cancelPw) void act(cancelFor, 'CANCELLED', cancelPw); }} />
            {cancelErr && <p role="alert" data-testid="cancel-password-error" style={{ color: 'var(--red-600)', fontWeight: 700, margin: '0.45rem 0 0' }}>{cancelErr}</p>}
            </>)}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => { setCancelFor(null); setCancelPw(''); setCancelErr(''); setCancelNoPw(false); }}>{t('common.cancel')}</button>
              {!cancelMissing && <button type="button" className="btn btn-primary" disabled={busyId === cancelFor.id || !cancelPw}
                onClick={() => void act(cancelFor, 'CANCELLED', cancelPw)} style={{ background: 'var(--red-600)' }}>
                {t('orders.cancelPwGo')}
              </button>}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" style={{ position: 'fixed', top: '4rem', insetInline: 0, marginInline: 'auto', width: 'fit-content', maxWidth: '92vw', background: 'var(--green-600)', color: 'var(--white)', padding: '0.6rem 1.1rem', borderRadius: 12, fontWeight: 700, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', zIndex: 60 }}>
          {toast}
        </div>
      )}
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>
            {t('orders.title')}
            {newCount > 0 && (
              <span style={{ background: 'var(--accent)', color: 'var(--white)', borderRadius: 999, fontSize: '0.8rem', padding: '0.15rem 0.6rem', marginInlineStart: '0.5rem', verticalAlign: 'middle' }}>
                {newCount} {t('orders.newBadge')}
              </span>
            )}
          </h1>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {live && (
              <span title={t('orders.live')} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: 'var(--green-600)', fontWeight: 700 }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, background: '#16a34a', display: 'inline-block' }} />
                {t('orders.live')}
              </span>
            )}
            <button type="button" onClick={() => void load()} style={ghostBtn}>{t('orders.refresh')}</button>
            <a href={`/dashboard/restaurants/${restaurantId}`} style={{ ...ghostBtn, textDecoration: 'none' }}>{t('orders.backToBuilder')}</a>
          </div>
        </div>

        <div role="tablist" style={{ display: 'flex', gap: '0.4rem', marginTop: '0.8rem' }}>
          {(['orders', 'tables'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} style={{
              padding: '0.4rem 0.95rem', borderRadius: 999, cursor: 'pointer', fontSize: '0.85rem', fontWeight: 800,
              border: `1.5px solid ${view === v ? 'var(--accent)' : 'var(--black-22)'}`,
              background: view === v ? 'var(--accent)' : 'transparent', color: view === v ? 'var(--white)' : 'inherit',
            }}>
              {t(v === 'orders' ? 'orders.tabOrders' : 'orders.tabTables')}
            </button>
          ))}
        </div>

        {view === 'tables' && <TablesBoard restaurantId={restaurantId} />}

        {view === 'orders' && (<>
        {canCreateOrder && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', marginTop: '0.7rem', flexWrap: 'wrap' }}>
            {pendingPrints.length > 0 && (
              <button type="button" className="btn btn-primary" style={{ padding: '0.35rem 0.8rem', fontSize: '0.82rem' }} onClick={() => setDraining(true)}>
                🖨 {t('orders.printPending')} ({pendingPrints.length})
              </button>
            )}
            {printerState && (printerState.waiting > 0 || printerState.failed > 0) && (
              <span data-testid="printer-status" style={{ fontSize: '0.8rem', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: 999, background: printerState.failed > 0 ? '#c0392b14' : '#9d3d1314', color: printerState.failed > 0 ? 'var(--red-600)' : 'var(--accent-strong)' }}>
                {printerState.failed > 0 ? t('printers.boardFailed').replace('{n}', String(printerState.failed)) : ''}{printerState.failed > 0 && printerState.waiting > 0 ? ' · ' : ''}
                {printerState.waiting > 0 ? t('printers.boardWaiting').replace('{n}', String(printerState.waiting)) : ''}
                {' '}
                <a href={`/dashboard/restaurants/${restaurantId}/printers`} style={{ color: 'inherit' }}>{t('printers.boardManage')}</a>
              </span>
            )}
            <label className="muted small" style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center', whiteSpace: 'nowrap' }} title={t('orders.autoPrintHint')}>
              <input type="checkbox" checked={autoPrint} onChange={toggleAutoPrint} /> {t('orders.autoPrint')}
            </label>
          </div>
        )}

        {isCashier && mine && (
          <section className="card" style={{ marginTop: '0.9rem', padding: '0.8rem 1rem' }}>
            <strong>{t('orders.myCollected')}</strong>
            <p style={{ margin: '0.2rem 0 0', fontSize: '1.25rem', fontWeight: 800 }}>{formatPrice(String(mine.totalCollected), mine.currency, locale)}</p>
            {mine.methods.length > 0 && (
              <p className="muted small" style={{ margin: '0.2rem 0 0' }}>
                {mine.methods.map((m) => `${t(`orders.method${m.method}`)} ${formatPrice(String(m.amount), mine.currency, locale)} (${m.count} ${t('orders.collectedCount')})`).join(' · ')}
              </p>
            )}
          </section>
        )}

        <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.9rem', flexWrap: 'wrap' }}>
          {(['ALL', ...STATUSES] as const).map((s) => (
            <button key={s} type="button" onClick={() => setFilter(s)} style={{
              padding: '0.35rem 0.8rem', borderRadius: 999, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700,
              border: `1.5px solid ${filter === s ? 'var(--accent)' : 'var(--black-22)'}`,
              background: filter === s ? 'var(--accent-14)' : 'transparent', color: 'inherit',
            }}>
              {s === 'ALL' ? t('orders.filterAll') : t(`orders.status.${s}`)}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }} data-testid="board-age">
          <span style={{ fontSize: '0.82rem', opacity: 0.7 }}>{t('orders.ageShow')}</span>
          {(['all', '2h', '6h', 'today'] as const).map((v) => (
            <button key={v} type="button" onClick={() => pickAge(v)} aria-pressed={maxAge === v} style={{
              padding: '0.25rem 0.7rem', borderRadius: 999, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700,
              border: `1.5px solid ${maxAge === v ? 'var(--accent)' : 'var(--black-22)'}`,
              background: maxAge === v ? 'var(--accent-14)' : 'transparent', color: 'inherit',
            }}>{t(`orders.age_${v}`)}</button>
          ))}
          {hiddenOld > 0 && (
            <span role="status" style={{ fontSize: '0.8rem', color: 'var(--accent-strong)', fontWeight: 700 }}>
              {t('orders.ageHidden').replace('{n}', String(hiddenOld))}{' '}
              <button type="button" onClick={() => pickAge('all')} style={{ background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer', color: 'inherit', font: 'inherit' }}>{t('orders.ageShowAll')}</button>
            </span>
          )}
        </div>

        {error && <p role="alert" style={{ color: 'var(--red-600)', marginTop: '1rem' }}>{error}</p>}
        {orders && sorted.length === 0 && <p style={{ opacity: 0.6, marginTop: '2rem', textAlign: 'center' }}>{t('orders.empty')}</p>}

        <div style={{ display: 'grid', gap: '0.8rem', marginTop: '1rem' }}>
          {sorted.map((o, oi) => (
            <OrderCard
              key={o.id}
              order={o}
              index={oi}
              isNew={fresh.has(o.id)}
              busy={busyId === o.id}
              payMethod={payFor[o.id] ?? 'CASH'}
              onPayMethod={(m) => setPayFor((p) => ({ ...p, [o.id]: m }))}
              locale={locale}
              t={t}
              restaurantId={restaurantId}
              role={role}
              token={token}
              couriers={couriers}
              canMute={canMute}
              isCashier={isCashier}
              onCollect={(m) => void collect(o, m)}
              onAct={(to) => void act(o, to)}
              onCancel={() => askCancel(o)}
              onPrint={() => enqueuePrint(o)}
              onEdit={() => setEditFor(o)}
              onDiscount={() => setDiscountFor(o)}
              onReload={load}
            />
          ))}
       </div>
        </>)}
      </main>
      {printing && (
        <div className="receipt-root">
          <Receipt order={printing} restaurantName={restName} logoUrl={restLogo} />
        </div>
      )}
    </>
  );
}

const ghostBtn: React.CSSProperties = {
  padding: '0.4rem 0.9rem', borderRadius: 9, border: '1.5px solid var(--black-22)',
  background: 'transparent', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', color: 'inherit',
};
