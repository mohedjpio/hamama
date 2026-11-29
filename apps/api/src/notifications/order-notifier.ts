/** Channel a customer order notification goes out on. */
export interface OrderStatusNotification {
  /** Digits-only customer phone as stored on the order. */
  customerPhone: string;
  orderNumber: number;
  status: string;
  restaurantName: string;
}

/**
 * Customer-facing order notifications (WhatsApp/SMS). Implementations must be
 * safe to call fire-and-forget: a provider outage must never fail an order
 * status change, so OrdersService catches and logs around sendOrderStatus.
 */
export interface OrderNotifier {
  readonly configured: boolean;
  sendOrderStatus(n: OrderStatusNotification): Promise<void>;
}
