import { composeReceipt } from '../../src/printing/receipt';

const base = {
  restaurantName: 'Hamama Demo', timezoneOffsetMinutes: 120, orderNumber: 226,
  customerName: 'أحمد ٣', courierName: null, createdAt: new Date('2026-12-04T21:00:00Z'),
  subtotal: '45', deliveryFee: '0', total: '45', currency: 'EGP',
  paymentMethod: 'CASH' as const, paymentStatus: 'UNPAID', collectedMethod: null,
  items: [{ productName: 'قهوة تركي', variantName: null, quantity: 1, lineTotal: '45' }],
};

describe('receipt for a dine-in (table) order', () => {
  it('prints the table and the guest name, not a pickup label', () => {
    const { lines } = composeReceipt({ ...base, type: 'DINE_IN', tableLabel: 'طاولة ١' });
    expect(lines).toContainEqual({ k: 'row', a: 'طاولة', b: 'طاولة ١ · أحمد ٣' });
    expect(lines.some((l) => l.k === 'row' && l.a === 'استلام')).toBe(false);
  });

  it('leaves delivery and pickup rows as they were', () => {
    expect(composeReceipt({ ...base, type: 'PICKUP' }).lines).toContainEqual({ k: 'row', a: 'استلام', b: 'أحمد ٣' });
    expect(composeReceipt({ ...base, type: 'DELIVERY' }).lines).toContainEqual({ k: 'row', a: 'توصيل', b: 'أحمد ٣' });
  });
});
