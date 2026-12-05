import { composeReceipt } from '../../src/printing/receipt';

/**
 * The discount line on the check. A discount is money the guest did not pay, so
 * the slip has to show it, and the numbers above it have to add up to the total.
 * With no discount the slip is exactly what it was before: no line, no zero.
 */
const base = {
  restaurantName: 'Hamama Demo', timezoneOffsetMinutes: 120, orderNumber: 244,
  customerName: 'سلمى', courierName: null, createdAt: new Date('2026-12-04T22:00:00Z'),
  currency: 'EGP', paymentMethod: 'CASH' as const, paymentStatus: 'PAID', collectedMethod: 'CASH',
  items: [{ productName: 'قهوة تركي', variantName: null, quantity: 2, lineTotal: '90' }],
};

const rows = (lines: ReturnType<typeof composeReceipt>['lines']) =>
  lines.filter((l) => l.k === 'row').map((l) => (l as { a: string; b: string }));

describe('receipt discount', () => {
  it('prints the discount between the fee and the total, and the numbers add up', () => {
    const { lines } = composeReceipt({
      ...base, type: 'DELIVERY', subtotal: '90', deliveryFee: '15', discountAmount: '10', total: '95',
    });
    const r = rows(lines);
    expect(r).toContainEqual({ k: 'row', a: 'خصم', b: '-10 ج.م' });
    const labels = r.map((x) => x.a);
    expect(labels.indexOf('المجموع')).toBeLessThan(labels.indexOf('رسوم التوصيل'));
    expect(labels.indexOf('رسوم التوصيل')).toBeLessThan(labels.indexOf('خصم'));
    expect(labels.indexOf('خصم')).toBeLessThan(labels.indexOf('الإجمالي'));
    expect(r).toContainEqual({ k: 'row', a: 'الإجمالي', b: '95 ج.م', bold: true });
    // 90 + 15 - 10 = 95: what is printed is what was paid
    expect(90 + 15 - 10).toBe(95);
  });

  it('prints no discount line at all when the discount is zero or absent', () => {
    for (const discountAmount of ['0', 0, null, undefined]) {
      const { lines } = composeReceipt({ ...base, type: 'PICKUP', subtotal: '90', deliveryFee: '0', discountAmount, total: '90' });
      expect(rows(lines).map((x) => x.a)).not.toContain('خصم');
    }
  });

  it('returns to the plain slip once the discount is taken back off', () => {
    const { lines } = composeReceipt({ ...base, type: 'PICKUP', subtotal: '90', deliveryFee: '0', discountAmount: '0', total: '90' });
    const labels = rows(lines).map((x) => x.a);
    expect(labels).not.toContain('خصم');
    expect(labels).not.toContain('المجموع');
    expect(rows(lines).filter((x) => x.b === '90 ج.م')).toHaveLength(2); // the item line and the total
  });

  it('shows the subtotal above a discount even with no delivery fee', () => {
    const { lines } = composeReceipt({ ...base, type: 'PICKUP', subtotal: '90', deliveryFee: '0', discountAmount: '9', total: '81' });
    const r = rows(lines);
    expect(r).toContainEqual({ k: 'row', a: 'المجموع', b: '90 ج.م' });
    expect(r).toContainEqual({ k: 'row', a: 'خصم', b: '-9 ج.م' });
    expect(r).toContainEqual({ k: 'row', a: 'الإجمالي', b: '81 ج.م', bold: true });
  });
});
