'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { useI18n } from '../I18n';
import { PasswordPrompt } from '../owner/EditPasswordUi';
import type { DiscountPreset, Order } from './types';

/**
 * A discount at the till: a fixed amount or a percentage off the whole order.
 * It is real money, so it is gated exactly like editing an order: a cashier and
 * a manager type the restaurant's edit password, the owner is not asked.
 */
export default function DiscountSheet({ restaurantId, order, role, token, onClose, onSaved }: {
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
                    border: chosenPresetId === p.id ? '2px solid var(--accent)' : '1.5px solid var(--black-22)',
                    background: chosenPresetId === p.id ? 'var(--accent-14)' : 'transparent', color: 'inherit',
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
                border: kind === k ? '2px solid var(--accent)' : '1.5px solid var(--black-22)',
                background: kind === k ? 'var(--accent-14)' : 'transparent', color: 'inherit',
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
          <strong style={{ color: preview > 0 ? 'var(--green-600)' : undefined }} data-testid="discount-preview">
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
            style={{ marginTop: '0.75rem', padding: '0.35rem 0.75rem', fontSize: '0.82rem', color: 'var(--red-600)', borderColor: 'var(--red-55)' }}>
            {t('orders.discountRemove')}
          </button>
        )}
        {msg && <p role="alert" data-testid="discount-error" style={{ color: 'var(--red-600)', fontWeight: 700, margin: '0.5rem 0 0' }}>{msg}</p>}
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
