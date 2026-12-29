import { cartTotals, formatQty, lineAmounts, round2 } from './money';

describe('bill money', () => {
  it('rounds half away from zero to two places', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(-1.005)).toBe(-1.01);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });

  it('prices a line the way the database does (the cases of billing_checks.sql)', () => {
    expect(lineAmounts(2, 60, 0, 18)).toEqual({ gross: 120, discount: 0, tax: 21.6, total: 141.6 });
    expect(lineAmounts(1, 60, 3, 18)).toEqual({ gross: 60, discount: 3, tax: 10.26, total: 67.26 });
    expect(lineAmounts(1, 60, 30, 18)).toEqual({ gross: 60, discount: 30, tax: 5.4, total: 35.4 });
    expect(lineAmounts(1, 5, 5, 0)).toEqual({ gross: 5, discount: 5, tax: 0, total: 0 });
    expect(lineAmounts(0.5, 300, 0, 0).total).toBe(150);
  });

  it('adds lines up', () => {
    const totals = cartTotals([lineAmounts(2, 60, 0, 18), lineAmounts(10, 5, 0, 0), lineAmounts(1, 300, 0, 0)]);
    expect(totals).toEqual({ subtotal: 470, discountTotal: 0, taxTotal: 21.6, grandTotal: 491.6 });
    expect(cartTotals([])).toEqual({ subtotal: 0, discountTotal: 0, taxTotal: 0, grandTotal: 0 });
  });

  it('shows quantities without trailing zeros', () => {
    expect(formatQty(2)).toBe('2');
    expect(formatQty(2.5)).toBe('2.5');
    expect(formatQty(0.125)).toBe('0.125');
  });
});
