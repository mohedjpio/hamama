import { composeReceipt } from '../../src/printing/receipt';

/**
 * The subtotal line on the check. With no fee and no tax the subtotal and the
 * total are the same number, and printing both reads as a mistake to the guest;
 * with a delivery fee the two differ and both have to be there.
 */
const base = {
  restaurantName: 'Hamama Demo', timezoneOffsetMinutes: 120, orderNumber: 241,
  customerName: 'سلمى', courierName: null, createdAt: new Date('2026-12-04T22:00:00Z'),
  currency: 'EGP', paymentMethod: 'CASH' as const, paymentStatus: 'UNPAID', collectedMethod: null,
  items: [{ productName: 'قهوة تركي', variantName: null, quantity: 2, lineTotal: '90' }],
};

const rows = (lines: ReturnType<typeof composeReceipt>['lines']) =>
  lines.filter((l) => l.k === 'row').map((l) => (l as { a: string; b: string }));

describe('receipt totals', () => {
  it('prints the total alone when there is no fee or tax', () => {
    const { lines } = composeReceipt({ ...base, type: 'DINE_IN', tableLabel: 'طاولة ٢', subtotal: '90', deliveryFee: '0', total: '90' });
    const labels = rows(lines).map((r) => r.a);
    expect(labels).toContain('الإجمالي');
    expect(labels).not.toContain('المجموع');
    expect(labels).not.toContain('رسوم التوصيل');
    expect(rows(lines).filter((r) => r.b === '90 ج.م')).toHaveLength(2); // the item line and the total
  });

  it('prints subtotal, fee and total when a delivery fee makes them differ', () => {
    const { lines } = composeReceipt({
      ...base, type: 'DELIVERY', subtotal: '90', deliveryFee: '15', total: '105',
    });
    const r = rows(lines);
    expect(r).toContainEqual({ k: 'row', a: 'المجموع', b: '90 ج.م' });
    expect(r).toContainEqual({ k: 'row', a: 'رسوم التوصيل', b: '15 ج.م' });
    expect(r).toContainEqual({ k: 'row', a: 'الإجمالي', b: '105 ج.م', bold: true });
    const labels = r.map((x) => x.a);
    expect(labels.indexOf('المجموع')).toBeLessThan(labels.indexOf('رسوم التوصيل'));
    expect(labels.indexOf('رسوم التوصيل')).toBeLessThan(labels.indexOf('الإجمالي'));
  });

  it('keeps the rule line so the money still sits in its own block', () => {
    const { lines } = composeReceipt({ ...base, type: 'PICKUP', subtotal: '90', deliveryFee: '0', total: '90' });
    const totalAt = lines.findIndex((l) => l.k === 'row' && l.a === 'الإجمالي');
    expect(lines[totalAt - 1]).toEqual({ k: 'rule' });
  });
});
