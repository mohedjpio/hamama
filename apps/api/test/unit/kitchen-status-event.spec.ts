import { kitchenStatusEvent } from '../../src/orders/orders.service';

const ev = (status: string) => ({ restaurantId: 'r1', orderId: 'o1', orderNumber: 7, status, type: 'DELIVERY' as const });

describe('kitchenStatusEvent (what the kitchen stream may carry)', () => {
  it.each(['CONFIRMED', 'PREPARING', 'READY'])('passes %s through unchanged', (s) => {
    expect(kitchenStatusEvent(ev(s))).toEqual(ev(s));
  });

  it.each(['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'])('turns %s into a redacted GONE signal', (s) => {
    const out = kitchenStatusEvent(ev(s));
    expect(out).toEqual({ restaurantId: 'r1', orderId: 'o1', orderNumber: 7, status: 'GONE' });
    expect(JSON.stringify(out)).not.toContain(s);
    expect(out).not.toHaveProperty('type');
  });

  it('sends nothing for NEW (kitchen never learns of unconfirmed orders)', () => {
    expect(kitchenStatusEvent(ev('NEW'))).toBeNull();
  });
});
