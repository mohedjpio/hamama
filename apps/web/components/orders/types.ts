/**
 * The shapes the orders screen and its sheets all speak: one order as the API
 * returns it, one line on it, its status, a courier account and a discount
 * preset. One file so the page and the sheets cannot drift apart.
 */

export type Status = 'NEW' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';

export interface OrderItem {
  id: string; productName: string; variantName: string | null;
  unitPrice: string; quantity: number; lineTotal: string;
  modifiers: { group: string; option: string; priceAdjustment: string }[];
}
export interface Order {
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


export interface CourierAccount { userId: string; name: string; email: string }

export interface DiscountPreset {
  id: string; name: string; kind: 'AMOUNT' | 'PERCENT'; value: number;
}
