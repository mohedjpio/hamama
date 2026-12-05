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

type Status = 'NEW' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
const STATUSES: Status[] = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];
const COLLECT_METHODS = ['CASH', 'CARD', 'INSTAPAY', 'EWALLET'] as const;
const NEXT_ACTIONS: Record<Status, { to: Status; labelKey: string }[]> = {
  NEW: [{ to: 'CONFIRMED', labelKey: 'orders.confirm' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  CONFIRMED: [{ to: 'PREPARING', labelKey: 'orders.prepare' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  PREPARING: [{ to: 'READY', labelKey: 'orders.ready' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  READY: [{ to: 'OUT_FOR_DELIVERY', labelKey: 'orders.outForDelivery' }, { to: 'COMPLETED', labelKey: 'orders.complete' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  OUT_FOR_DELIVERY: [{ to: 'COMPLETED', labelKey: 'orders.complete' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  COMPLETED: [],
  CANCELLED: [],
};

interface OrderItem {
  id: string; productName: string; variantName: string | null;
  unitPrice: string; quantity: number; lineTotal: string;
  modifiers: { group: string; option: string; priceAdjustment: string }[];
}
interface Order {
  id: string; orderNumber: number; status: Status; type: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  /** The table the guest scanned, for a DINE_IN order. */
  tableLabel?: string | null;
  customerName: string; customerPhone: string | null; delayed?: boolean; customerAddress: string | null; customerNotes: string | null;
  subtotal: string; deliveryFee: string; deliveryZone: string | null;
  courierName: string | null; courierPhone: string | null;
  courierUserId?: string | null; courierAssignedAt?: string | null;
  total: string; currency: string; createdAt: string; items: OrderItem[];
  paymentMethod?: 'CASH' | 'ONLINE';
  collectedMethod?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | null;
  /** Money taken off at the till. Zero means none. */
  discountAmount?: string | null;
  discountKind?: 'AMOUNT' | 'PERCENT' | null;
  discountValue?: string | null;
  discountReason?: string | null;
  paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
  editLogs?: { id: string; at: string; actor: { name: string } | null; changes: { field: string; from: string; to: string }[] }[];
}

const STATUS_COLORS: Record<Status, string> = {
  NEW: '#c14e1d', CONFIRMED: '#2563eb', PREPARING: '#b45309',
  READY: '#15803d', OUT_FOR_DELIVERY: '#7c3aed', COMPLETED: '#4b5563', CANCELLED: '#9ca3af',
};

interface CourierAccount { userId: string; name: string; email: string }

function CourierEditor({ restaurantId, order, token, couriers, onSaved, locked, role }: {
  restaurantId: string; order: Order; token: () => string; couriers: CourierAccount[]; onSaved: () => Promise<void>; locked?: boolean; role: string | null;
}) {
  const { t } = useI18n();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // Changing the courier is an edit: a cashier or manager types the edit password first; the owner does not.
  const needsPw = role === 'CASHIER' || role === 'MANAGER';
  const [pending, setPending] = useState<{ to: string | null } | null>(null);

  /** The courier is always an account of this restaurant; name and phone come from it. Resolves null on success, else the error code. */
  const assign = async (courierUserId: string | null, editPassword?: string): Promise<string | null> => {
    setBusy(true);
    setMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/courier-assignment`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ courierUserId, ...(editPassword ? { editPassword } : {}) }),
      });
      setMsg(t('orders.courierAssigned'));
      await onSaved();
      return null;
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'GENERIC';
      if (!editPassword) setMsg(t(`errors.${code}`));
      return code;
    } finally {
      setBusy(false);
    }
  };

  // The select already shows the courier's name; here we show the phone that came with the account.
  // Orders assigned before the picker existed have no account, so they keep their typed name and phone.
  const info = order.courierUserId ? (
    order.courierPhone
      ? <a href={`tel:${order.courierPhone}`} dir="ltr" style={{ fontSize: '0.85rem', color: '#7c3aed', fontWeight: 700, textDecoration: 'none' }}>{order.courierPhone}</a>
      : <span className="muted small">{t('orders.courierNoPhone')}</span>
  ) : (order.courierName || order.courierPhone) ? (
    <span style={{ fontSize: '0.85rem' }}>
      {order.courierName}{' '}
      {order.courierPhone ? <a href={`tel:${order.courierPhone}`} dir="ltr" style={{ color: '#7c3aed', fontWeight: 700, textDecoration: 'none' }}>{order.courierPhone}</a> : null}
    </span>
  ) : null;

  if (locked) {
    return (
      <p className="muted small" style={{ margin: '0.5rem 0 0' }}>
        🛵 {info} · {t('orders.courierLocked')}
      </p>
    );
  }
  return (
    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.6rem', padding: '0.5rem 0.6rem', background: '#7c3aed10', borderRadius: 10 }}>
      <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>🛵 {t('orders.courier')}</span>
      {couriers.length > 0 ? (
        <select
          aria-label={t('orders.courierAssign')}
          value={order.courierUserId ?? ''}
          disabled={busy}
          onChange={(e) => { const to = e.target.value || null; if (needsPw) setPending({ to }); else void assign(to); }}
          className="input" style={{ maxWidth: 190, padding: '0.3rem 0.5rem', fontSize: '0.85rem' }}
        >
          <option value="">{t('orders.courierNone')}</option>
          {couriers.map((c) => <option key={c.userId} value={c.userId}>{c.name}</option>)}
        </select>
      ) : (
        <span className="muted small">{t('orders.courierNoneAdded')}</span>
      )}
      {info}
      {msg && <span className="muted small">{msg}</span>}
      {pending && (
        <PasswordPrompt restaurantId={restaurantId} role={role} token={token}
          title={t('orders.courierPwTitle')} lead={t('orders.courierPwLead')} goLabel={t('orders.courierPwGo')}
          onClose={() => setPending(null)}
          onSubmit={async (pw) => { const code = await assign(pending.to, pw); if (!code) setPending(null); return code; }} />
      )}
    </div>
  );
}

/** Edit-log values are stored as plain strings; type and payment method are shown in the viewer's language. */
function editVal(field: string, v: string, t: (k: string) => string): string {
  if (field === 'type') return t(v === 'DELIVERY' ? 'orders.delivery' : v === 'DINE_IN' ? 'orders.dineIn' : 'orders.pickup');
  if (field === 'paymentMethod') return t(v === 'CASH' ? 'orders.payCash' : 'orders.payOnline');
  return v;
}

interface DiscountPreset {
  id: string; name: string; kind: 'AMOUNT' | 'PERCENT'; value: number;
}

/**
 * A discount at the till: a fixed amount or a percentage off the whole order.
 * It is real money, so it is gated exactly like editing an order: a cashier and
 * a manager type the restaurant's edit password, the owner is not asked.
 */
function DiscountSheet({ restaurantId, order, role, token, onClose, onSaved }: {
  restaurantId: string; order: Order; role: string | null; token: () => string;
  onClose: () => void; onSaved: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  // The discount asks for the password from everyone, the owner included: it is
  // money off the bill, and that is his rule for this one action.
  const needsPw = true;
  const [kind, setKind] = useState<'AMOUNT' | 'PERCENT'>(order.discountKind === 'PERCENT' ? 'PERCENT' : 'AMOUNT');
  const [value, setValue] = useState(order.discountValue && Number(order.discountValue) > 0 ? String(Number(order.discountValue)) : '');
  const [reason, setReason] = useState('');
  // The shop's saved discounts, offered above the manual fields.
  const [presets, setPresets] = useState<DiscountPreset[]>([]);
  const [chosenPresetId, setChosenPresetId] = useState<string | null>(null);
  const [askPw, setAskPw] = useState(false);
  // Taking the discount back off is the same edit, so it asks the same question.
  const [askRemovePw, setAskRemovePw] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const hasDiscount = Number(order.discountAmount ?? 0) > 0;

  useEffect(() => {
    void (async () => {
      try { setPresets(await apiFetch<DiscountPreset[]>(`/restaurants/${restaurantId}/discount-presets`, { token: token() })); }
      catch { /* no presets is not an error: the manual fields still work */ }
    })();
  }, [restaurantId]);

  const pickPreset = (p: DiscountPreset) => {
    setChosenPresetId(p.id);
    setKind(p.kind);
    setValue(String(p.value));
    if (msg) setMsg('');
  };

  const subtotal = Number(order.subtotal);
  const fee = Number(order.deliveryFee);
  const entered = Number(value);
  const preview = Number.isFinite(entered) && entered > 0
    ? Math.round((kind === 'PERCENT' ? (subtotal * entered) / 100 : entered) * 100) / 100
    : 0;
  const after = Math.round((subtotal + fee - preview) * 100) / 100;

  /** Resolves null when it worked, or the API error code. */
  const send = async (pw?: string): Promise<string | null> => {
    setBusy(true);
    setMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/discount`, {
        method: 'POST', token: token(),
        body: JSON.stringify({
          kind, value: entered,
          ...(chosenPresetId ? { presetId: chosenPresetId } : {}),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          ...(pw ? { editPassword: pw } : {}),
        }),
      });
      await onSaved();
      onClose();
      return null;
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'GENERIC';
      if (!pw) setMsg(t(`errors.${code}`));
      return code;
    } finally {
      setBusy(false);
    }
  };

  const remove = async (pw?: string): Promise<string | null> => {
    setBusy(true);
    setMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/discount`, {
        method: 'DELETE', token: token(),
        body: JSON.stringify(pw ? { editPassword: pw } : {}),
      });
      await onSaved();
      onClose();
      return null;
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'GENERIC';
      if (!pw) setMsg(t(`errors.${code}`));
      return code;
    } finally {
      setBusy(false);
    }
  };

  const go = () => {
    if (!(entered > 0)) { setMsg(t('errors.ORDER_DISCOUNT_INVALID')); return; }
    if (needsPw) { setAskPw(true); return; }
    void send();
  };

  const goRemove = () => {
    if (needsPw) { setAskRemovePw(true); return; }
    void remove();
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t('orders.discountTitle')}
      style={{ position: 'fixed', inset: 0, background: '#291f27aa', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: '1rem' }}>
      <div className="card" style={{ padding: '1.1rem', maxWidth: 400, width: '100%' }} data-testid="discount-sheet">
        <strong style={{ fontSize: '1.05rem' }}>{t('orders.discountTitle')} #{order.orderNumber}</strong>
        <p className="muted small" style={{ margin: '0.3rem 0 0.8rem' }}>{t('orders.discountLead')}</p>
        {presets.length > 0 && (
          <div style={{ marginBottom: '0.6rem' }}>
            <div className="muted small" style={{ marginBottom: '0.3rem' }}>{t('orders.discountPresets')}</div>
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              {presets.map((p) => (
                <button key={p.id} type="button" onClick={() => pickPreset(p)} aria-pressed={chosenPresetId === p.id}
                  data-testid={`discount-preset-${p.name}`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.35rem', maxWidth: '100%', minWidth: 0,
                    padding: '0.4rem 0.7rem', borderRadius: 999, cursor: 'pointer', fontWeight: 800, fontSize: '0.82rem',
                    border: chosenPresetId === p.id ? '2px solid #c14e1d' : '1.5px solid #00000022',
                    background: chosenPresetId === p.id ? '#c14e1d14' : 'transparent', color: 'inherit',
                  }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{p.name}</span>
                  <span style={{ flexShrink: 0, whiteSpace: 'nowrap', opacity: 0.75 }}>
                    {p.kind === 'PERCENT' ? `${p.value}%` : formatPrice(String(p.value), order.currency, locale)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.6rem' }}>
          {(['AMOUNT', 'PERCENT'] as const).map((k) => (
            <button key={k} type="button" onClick={() => { setKind(k); setChosenPresetId(null); }} aria-pressed={kind === k}
              data-testid={`discount-kind-${k.toLowerCase()}`}
              style={{
                flex: 1, padding: '0.45rem 0.6rem', borderRadius: 9, cursor: 'pointer', fontWeight: 800, fontSize: '0.85rem',
                border: kind === k ? '2px solid #c14e1d' : '1.5px solid #00000022',
                background: kind === k ? '#c14e1d14' : 'transparent', color: 'inherit',
              }}>
              {t(k === 'AMOUNT' ? 'orders.discountAmount' : 'orders.discountPercent')}
            </button>
          ))}
        </div>
        <label className="muted small" style={{ display: 'block', marginBottom: '0.2rem' }}>{t('orders.discountValue')}</label>
        <input className="input" style={{ width: '100%' }} type="number" min={0} step="0.01" inputMode="decimal" dir="ltr"
          data-testid="discount-value" value={value}
          onChange={(e) => { setValue(e.target.value); setChosenPresetId(null); if (msg) setMsg(''); }} />
        <label className="muted small" style={{ display: 'block', margin: '0.6rem 0 0.2rem' }}>{t('orders.discountReason')}</label>
        <input className="input" style={{ width: '100%' }} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.7rem', fontSize: '0.9rem' }}>
          <span className="muted small">{t('orders.discountOnOrder')}</span>
          <strong style={{ color: preview > 0 ? '#15803d' : undefined }} data-testid="discount-preview">
            {preview > 0 ? `-${formatPrice(String(preview), order.currency, locale)}` : '-'}
          </strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.25rem', fontSize: '0.95rem' }}>
          <span className="muted small">{t('orders.discountNewTotal')}</span>
          <strong data-testid="discount-new-total">{formatPrice(String(after), order.currency, locale)}</strong>
        </div>
        {/* Taking it back off sits on its own line: it is the undo, not a third button in the row. */}
        {hasDiscount && (
          <button type="button" className="btn btn-ghost" data-testid="discount-remove" disabled={busy} onClick={goRemove}
            style={{ marginTop: '0.75rem', padding: '0.35rem 0.75rem', fontSize: '0.82rem', color: '#c0392b', borderColor: '#c0392b55' }}>
            {t('orders.discountRemove')}
          </button>
        )}
        {msg && <p role="alert" data-testid="discount-error" style={{ color: '#c0392b', fontWeight: 700, margin: '0.5rem 0 0' }}>{msg}</p>}
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.9rem', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('orders.editCancel')}</button>
          <button type="button" className="btn btn-primary" data-testid="discount-apply" disabled={busy || !(entered > 0)} onClick={go}>
            {t('orders.discountApply')}
          </button>
        </div>
      </div>
      {askPw && (
        <PasswordPrompt restaurantId={restaurantId} role={role} token={token}
          title={t('orders.discountPwTitle')} lead={t('orders.discountPwLead')} goLabel={t('orders.discountApply')}
          onClose={() => setAskPw(false)}
          onSubmit={async (pw) => { const code = await send(pw); if (!code) setAskPw(false); return code; }} />
      )}
      {askRemovePw && (
        <PasswordPrompt restaurantId={restaurantId} role={role} token={token}
          title={t('orders.discountRemovePwTitle')} lead={t('orders.discountRemovePwLead')} goLabel={t('orders.discountRemove')}
          onClose={() => setAskRemovePw(false)}
          onSubmit={async (pw) => { const code = await remove(pw); if (!code) setAskRemovePw(false); return code; }} />
      )}
    </div>
  );
}

function ago(iso: string, t: (k: string) => string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return t('orders.now');
  if (mins < 60) return `${mins} ${t('orders.minutesAgo')}`;
  return `${Math.floor(mins / 60)} ${t('orders.hoursAgo')} ${mins % 60 ? `${mins % 60} ${t('orders.minutesAgo')}` : ''}`.trim();
}

export default function OrdersPage() {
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

  const [orders, setOrders] = useState<Order[] | null>(null);
  const [role, setRole] = useState<string | null>(null);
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
  const [chatFor, setChatFor] = useState<string | null>(null);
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
  const [historyFor, setHistoryFor] = useState<string | null>(null);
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
  const collect = async (order: Order) => {
    setBusyId(order.id);
    setError('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/collect`, {
        // The till is the drawer: the server moves a table order to the shift open on this device.
        method: 'POST', token: token(), body: JSON.stringify({ collectedMethod: payFor[order.id] ?? 'CASH', deviceId: getDeviceId() }),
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
            {cancelErr && <p role="alert" data-testid="cancel-password-error" style={{ color: '#c0392b', fontWeight: 700, margin: '0.45rem 0 0' }}>{cancelErr}</p>}
            </>)}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => { setCancelFor(null); setCancelPw(''); setCancelErr(''); setCancelNoPw(false); }}>{t('common.cancel')}</button>
              {!cancelMissing && <button type="button" className="btn btn-primary" disabled={busyId === cancelFor.id || !cancelPw}
                onClick={() => void act(cancelFor, 'CANCELLED', cancelPw)} style={{ background: '#c0392b' }}>
                {t('orders.cancelPwGo')}
              </button>}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" style={{ position: 'fixed', top: '4rem', insetInline: 0, marginInline: 'auto', width: 'fit-content', maxWidth: '92vw', background: '#15803d', color: '#fff', padding: '0.6rem 1.1rem', borderRadius: 12, fontWeight: 700, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', zIndex: 60 }}>
          {toast}
        </div>
      )}
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>
            {t('orders.title')}
            {newCount > 0 && (
              <span style={{ background: '#c14e1d', color: '#fff', borderRadius: 999, fontSize: '0.8rem', padding: '0.15rem 0.6rem', marginInlineStart: '0.5rem', verticalAlign: 'middle' }}>
                {newCount} {t('orders.newBadge')}
              </span>
            )}
          </h1>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {live && (
              <span title={t('orders.live')} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: '#15803d', fontWeight: 700 }}>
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
              border: `1.5px solid ${view === v ? '#c14e1d' : '#00000022'}`,
              background: view === v ? '#c14e1d' : 'transparent', color: view === v ? '#fff' : 'inherit',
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
              <span data-testid="printer-status" style={{ fontSize: '0.8rem', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: 999, background: printerState.failed > 0 ? '#c0392b14' : '#9d3d1314', color: printerState.failed > 0 ? '#c0392b' : '#9d3d13' }}>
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
              border: `1.5px solid ${filter === s ? '#c14e1d' : '#00000022'}`,
              background: filter === s ? '#c14e1d14' : 'transparent', color: 'inherit',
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
              border: `1.5px solid ${maxAge === v ? '#c14e1d' : '#00000022'}`,
              background: maxAge === v ? '#c14e1d14' : 'transparent', color: 'inherit',
            }}>{t(`orders.age_${v}`)}</button>
          ))}
          {hiddenOld > 0 && (
            <span role="status" style={{ fontSize: '0.8rem', color: '#9d3d13', fontWeight: 700 }}>
              {t('orders.ageHidden').replace('{n}', String(hiddenOld))}{' '}
              <button type="button" onClick={() => pickAge('all')} style={{ background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer', color: 'inherit', font: 'inherit' }}>{t('orders.ageShowAll')}</button>
            </span>
          )}
        </div>

        {error && <p role="alert" style={{ color: '#c0392b', marginTop: '1rem' }}>{error}</p>}
        {orders && sorted.length === 0 && <p style={{ opacity: 0.6, marginTop: '2rem', textAlign: 'center' }}>{t('orders.empty')}</p>}

        <div style={{ display: 'grid', gap: '0.8rem', marginTop: '1rem' }}>
          {sorted.map((o, oi) => (
            <article key={o.id} className={'o-order' + (fresh.has(o.id) ? ' o-order-new' : '')} style={{
              '--i': Math.min(oi, 8),
              background: 'var(--card, #fff)', borderRadius: 14, padding: '1rem',
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
              borderInlineStart: `4px solid ${STATUS_COLORS[o.status]}`,
            } as React.CSSProperties}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.55rem' }}>
                  <strong style={{ fontSize: '1.15rem' }}>#{o.orderNumber}</strong>
                  <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>{ago(o.createdAt, t)}</span>
                  <span style={{ fontSize: '0.8rem', background: '#00000010', borderRadius: 6, padding: '0.1rem 0.5rem' }}>
                    {o.type === 'DINE_IN'
                      ? `${t('orders.dineIn')}${o.tableLabel ? ` · ${o.tableLabel}` : ''}`
                      : t(o.type === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup')}{o.deliveryZone ? ` · ${o.deliveryZone}` : ''}
                  </span>
                  {o.paymentMethod === 'ONLINE' && (
                    <span style={{
                      fontSize: '0.78rem', borderRadius: 6, padding: '0.1rem 0.5rem', fontWeight: 800,
                      background: o.paymentStatus === 'PAID' ? '#1e84491c' : o.paymentStatus === 'FAILED' ? '#c0392b1c' : '#b9770e1c',
                      color: o.paymentStatus === 'PAID' ? '#1e8449' : o.paymentStatus === 'FAILED' ? '#c0392b' : '#b9770e',
                    }}>
                      {t('orders.payOnline')} · {t(`orders.pay.${o.paymentStatus ?? 'UNPAID'}`)}
                    </span>
                  )}
                  {o.paymentMethod === 'CASH' && (
                    <span style={{ fontSize: '0.78rem', background: '#00000010', borderRadius: 6, padding: '0.1rem 0.5rem', fontWeight: 700, opacity: 0.75 }}>
                      {t('orders.payCash')}
                    </span>
                  )}
                </div>
                <span style={{ color: STATUS_COLORS[o.status], fontWeight: 800, fontSize: '0.85rem' }}>
                  {o.delayed && (
                    <span style={{ background: '#c0392b', color: '#fff', borderRadius: 6, padding: '0.1rem 0.5rem', fontSize: '0.75rem', marginInlineEnd: '0.4rem' }}>
                      ⏱ {t('orders.delayed')}
                    </span>
                  )}
                  {t(`orders.status.${o.status}`)}
                </span>
              </div>

              <div style={{ marginTop: '0.6rem', fontSize: '0.92rem' }}>
                <strong>{o.customerName}</strong>{' '}
                {/* A table order has no phone to call: the guest is in the room. */}
                {o.type !== 'DINE_IN' && (o.customerPhone ? (
                  <a href={`tel:${o.customerPhone}`} dir="ltr" style={{ color: '#c14e1d', fontWeight: 700, textDecoration: 'none' }}>
                    {o.customerPhone}
                  </a>
                ) : (
                  <span className="muted small">🔒 {t('orders.phoneHidden')}</span>
                ))}
                {o.customerAddress && <p style={{ margin: '0.2rem 0 0', opacity: 0.85 }}>{o.customerAddress}</p>}
                {o.customerNotes && (
                  <p style={{ margin: '0.3rem 0 0', fontSize: '0.84rem', background: '#b4530914', borderRadius: 8, padding: '0.35rem 0.6rem' }}>
                    {t('orders.notes')}: {o.customerNotes}
                  </p>
                )}
              </div>

              <ul style={{ listStyle: 'none', margin: '0.7rem 0 0', padding: '0.6rem 0 0', borderTop: '1px solid #00000012', display: 'grid', gap: '0.3rem' }}>
                {o.items.map((it) => (
                  <li key={it.id} style={{ fontSize: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <span>{it.quantity}× {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}</span>
                      <span style={{ opacity: 0.75 }}>{formatPrice(it.lineTotal, o.currency, locale)}</span>
                    </div>
                    {it.modifiers.map((m, i) => (
                      <p key={i} style={{ fontSize: '0.78rem', opacity: 0.6, margin: '0.1rem 0 0 1rem' }}>+ {m.group}: {m.option}</p>
                    ))}
                  </li>
                ))}
              </ul>

              {o.editLogs && o.editLogs.length > 0 && (
                <div style={{ marginTop: '0.5rem' }}>
                  <button type="button" onClick={() => setHistoryFor((cur) => (cur === o.id ? null : o.id))} aria-expanded={historyFor === o.id}
                    style={{ background: '#2563eb14', color: '#1d4ed8', border: 'none', borderRadius: 6, padding: '0.15rem 0.55rem', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
                    ✎ {t('orders.editedBadge')} ({o.editLogs.length})
                  </button>
                  {historyFor === o.id && (
                    <ul data-testid="edit-history" style={{ listStyle: 'none', margin: '0.4rem 0 0', padding: '0.5rem 0.7rem', background: '#2563eb0a', borderRadius: 8, display: 'grid', gap: '0.5rem', fontSize: '0.8rem' }}>
                      {[...o.editLogs].reverse().map((l) => (
                        <li key={l.id}>
                          <strong>{new Date(l.at).toLocaleString(locale === 'ar' ? 'ar-EG' : locale)}</strong>{l.actor ? ` · ${t('orders.editedBy')} ${l.actor.name}` : ''}
                          {l.changes.map((c, i) => (
                            <div key={i} style={{ marginTop: '0.15rem' }}>
                              <span style={{ opacity: 0.7 }}>{t(`orders.ef_${c.field}`)}:</span>{' '}
                              <span style={{ textDecoration: 'line-through', opacity: 0.6, whiteSpace: 'pre-line' }}>{editVal(c.field, c.from, t) || '-'}</span>{' → '}
                              <span style={{ fontWeight: 700, whiteSpace: 'pre-line' }}>{editVal(c.field, c.to, t) || '-'}</span>
                            </div>
                          ))}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {o.collectedMethod && (
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.82rem', fontWeight: 700, color: '#15803d' }}>
                  ✓ {t('orders.collected')}: {t(`method.${o.collectedMethod}`)}
                </p>
              )}

              {o.type === 'DELIVERY' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                <CourierEditor restaurantId={restaurantId} role={role} order={o} token={token} couriers={couriers} onSaved={load} locked={isCashier && o.status === 'OUT_FOR_DELIVERY'} />
              )}

              {o.courierUserId && (
                <>
                  <button type="button" className="btn btn-ghost" style={{ marginTop: '0.5rem', padding: '0.25rem 0.6rem', fontSize: '0.85rem' }}
                    onClick={() => setChatFor((cur) => (cur === o.id ? null : o.id))}>
                    💬 {t('chat.title')}
                  </button>
                  {chatFor === o.id && (
                    <OrderChat path={`/restaurants/${restaurantId}/orders/${o.id}/chat`} authToken={token}
                      mutePath={canMute ? `/restaurants/${restaurantId}/orders/${o.id}/chat/mute` : undefined}
                      onClose={() => setChatFor(null)} />
                  )}
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.7rem', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div>
                  {o.type === 'DELIVERY' && Number(o.deliveryFee) > 0 && (
                    <p style={{ margin: 0, fontSize: '0.78rem', opacity: 0.65 }}>
                      {t('orders.deliveryFee')}: {formatPrice(o.deliveryFee, o.currency, locale)}
                    </p>
                  )}
                  {Number(o.discountAmount ?? 0) > 0 && (
                    <p style={{ margin: 0, fontSize: '0.78rem', fontWeight: 800, color: '#15803d' }} data-testid={`discount-line-${o.orderNumber}`}>
                      {t('orders.discountOnOrder')}: -{formatPrice(String(o.discountAmount), o.currency, locale)}
                    </p>
                  )}
                  <strong>{t('orders.total')}: {formatPrice(o.total, o.currency, locale)}</strong>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {o.paymentMethod === 'CASH' && !o.collectedMethod && o.status !== 'CANCELLED' && (
                    <span style={{ display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
                      <select value={payFor[o.id] ?? 'CASH'} onChange={(e) => setPayFor((p) => ({ ...p, [o.id]: e.target.value as typeof COLLECT_METHODS[number] }))}
                        aria-label={t('orders.collect')}
                        style={{ padding: '0.35rem 0.4rem', borderRadius: 8, border: '1px solid #00000022', fontSize: '0.82rem' }}>
                        {COLLECT_METHODS.map((m) => <option key={m} value={m}>{t(`method.${m}`)}</option>)}
                      </select>
                      <button type="button" className="till-btn till-btn-calm" disabled={busyId === o.id} onClick={() => void collect(o)} style={{
                        padding: '0.45rem 0.85rem', borderRadius: 9, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
                        border: 'none', background: '#15803d', color: '#fff', opacity: busyId === o.id ? 0.6 : 1,
                      }}>
                        {t('orders.collect')}
                      </button>
                    </span>
                  )}
                  {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                    <button type="button" className="btn btn-ghost" data-testid={`edit-order-${o.orderNumber}`} style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem' }} onClick={() => setEditFor(o)}>
                      ✎ {t('orders.edit')}
                    </button>
                  )}
                  {o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && !o.collectedMethod && (
                    <button type="button" className="btn btn-ghost" data-testid={`discount-order-${o.orderNumber}`} style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem' }} onClick={() => setDiscountFor(o)}>
                      − {t('orders.discount')}
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost" style={{ padding: '0.45rem 0.8rem', fontSize: '0.85rem' }} onClick={() => enqueuePrint(o)}>
                    🖨 {t('orders.print')}
                  </button>
                  {isCashier && o.paymentStatus === 'PAID' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                    <span className="muted small" style={{ alignSelf: 'center' }}>{t('orders.paidCancelManager')}</span>
                  )}
                  {NEXT_ACTIONS[o.status].filter((a) => !(isCashier && a.to === 'CANCELLED' && o.paymentStatus === 'PAID')).map((a) => (
                    <button key={a.to} type="button" className={a.to === 'CANCELLED' ? 'till-btn till-btn-calm' : 'till-btn'} disabled={busyId === o.id} onClick={() => (a.to === 'CANCELLED' ? askCancel(o) : void act(o, a.to))} style={{
                      padding: '0.45rem 0.95rem', borderRadius: 9, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
                      border: a.to === 'CANCELLED' ? '1.5px solid #c0392b55' : 'none',
                      background: a.to === 'CANCELLED' ? 'transparent' : '#c14e1d',
                      color: a.to === 'CANCELLED' ? '#c0392b' : '#fff',
                      opacity: busyId === o.id ? 0.6 : 1,
                    }}>
                      {t(a.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
            </article>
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
  padding: '0.4rem 0.9rem', borderRadius: 9, border: '1.5px solid #00000022',
  background: 'transparent', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', color: 'inherit',
};
