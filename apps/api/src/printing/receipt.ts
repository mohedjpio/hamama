/**
 * The check as plain lines, composed on the server in Arabic (the restaurant's
 * working language) so the till agent stays dumb: it only lays lines out.
 * Same content as the browser Receipt: no customer phone, no address.
 */
export type ReceiptLine =
  | { k: 'title'; a: string }
  | { k: 'center'; a: string }
  | { k: 'rule' }
  | { k: 'row'; a: string; b: string; bold?: boolean };

export interface ReceiptInput {
  restaurantName: string;
  /**
   * The restaurant's own uploaded logo, read from its settings for this order's
   * tenant. Absent (or null) prints the name alone: there is no house mark and
   * no default image, so one restaurant's logo can never land on another's slip.
   */
  logoUrl?: string | null;
  /** Minutes east of UTC the receipt prints the order time in. */
  timezoneOffsetMinutes: number;
  orderNumber: number;
  type: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  customerName: string;
  /** Set for a DINE_IN order: the table the guest ordered from. */
  tableLabel?: string | null;
  courierName: string | null;
  createdAt: Date;
  subtotal: unknown;
  deliveryFee: unknown;
  /** Money taken off the order at the till. Zero (or absent) prints no line at all. */
  discountAmount?: unknown;
  total: unknown;
  currency: string;
  paymentMethod: 'CASH' | 'ONLINE';
  paymentStatus: string;
  collectedMethod: string | null;
  items: { productName: string; variantName: string | null; quantity: number; lineTotal: unknown }[];
}

const METHOD: Record<string, string> = { CASH: 'كاش', CARD: 'كارت', INSTAPAY: 'انستاباي', EWALLET: 'محفظة', ONLINE: 'أونلاين' };

export function money(v: unknown, currency: string): string {
  const n = Number(String(v));
  const txt = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return `${txt} ${currency === 'EGP' ? 'ج.م' : currency}`;
}

export function composeReceipt(o: ReceiptInput): { lines: ReceiptLine[]; logoUrl: string | null } {
  // Shift the instant by the restaurant's offset and print it as UTC, so the
  // receipt shows the shop's clock without naming a zone.
  const when = new Intl.DateTimeFormat('ar-EG', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'short' })
    .format(new Date(o.createdAt.getTime() + o.timezoneOffsetMinutes * 60_000));
  const paidOnline = o.paymentMethod === 'ONLINE' && o.paymentStatus === 'PAID';
  const paidBy = paidOnline ? METHOD.ONLINE : o.collectedMethod ? METHOD[o.collectedMethod] ?? o.collectedMethod : 'لم يُدفع';
  const lines: ReceiptLine[] = [
    { k: 'title', a: o.restaurantName },
    { k: 'center', a: 'فاتورة' },
    { k: 'rule' },
    { k: 'row', a: `#${o.orderNumber}`, b: when },
    {
      k: 'row',
      a: o.type === 'DELIVERY' ? 'توصيل' : o.type === 'DINE_IN' ? 'طاولة' : 'استلام',
      b: o.type === 'DINE_IN' && o.tableLabel ? `${o.tableLabel} · ${o.customerName}` : o.customerName,
    },
  ];
  if (o.type === 'DELIVERY' && o.courierName) lines.push({ k: 'row', a: 'المندوب', b: o.courierName });
  lines.push({ k: 'rule' });
  for (const i of o.items) {
    lines.push({ k: 'row', a: `${i.quantity} × ${i.productName}${i.variantName ? ` (${i.variantName})` : ''}`, b: money(i.lineTotal, o.currency) });
  }
  // The subtotal line only earns its place when it says something the total does
  // not: with no fee and no tax the two numbers are identical, and a customer
  // reading the same figure twice takes it for a mistake.
  if (Number(String(o.subtotal)) !== Number(String(o.total))) {
    lines.push({ k: 'rule' }, { k: 'row', a: 'المجموع', b: money(o.subtotal, o.currency) });
  } else {
    lines.push({ k: 'rule' });
  }
  if (Number(String(o.deliveryFee)) > 0) lines.push({ k: 'row', a: 'رسوم التوصيل', b: money(o.deliveryFee, o.currency) });
  // Only a real discount earns a line: a zero one on every slip is noise, and the
  // totals above it already add up to the total below.
  if (Number(String(o.discountAmount ?? 0)) > 0) lines.push({ k: 'row', a: 'خصم', b: `-${money(o.discountAmount, o.currency)}` });
  lines.push({ k: 'row', a: 'الإجمالي', b: money(o.total, o.currency), bold: true });
  lines.push({ k: 'row', a: 'الدفع', b: paidBy }, { k: 'rule' }, { k: 'center', a: 'شكراً لزيارتكم' });
  return { lines, logoUrl: o.logoUrl ?? null };
}

export function composeTestPage(restaurantName: string, deviceName: string): { lines: ReceiptLine[] } {
  return {
    lines: [
      { k: 'title', a: restaurantName },
      { k: 'center', a: 'صفحة اختبار الطباعة' },
      { k: 'rule' },
      { k: 'row', a: 'الجهاز', b: deviceName },
      { k: 'row', a: 'الوقت', b: new Date().toISOString().slice(0, 16).replace('T', ' ') },
      { k: 'rule' },
      { k: 'center', a: 'الطباعة شغالة' },
    ],
  };
}
