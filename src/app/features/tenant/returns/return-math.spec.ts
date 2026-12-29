import { ReturnableLine, returnAmounts, returnable, splitReturn } from './return-math';
describe('return math', () => {
  // Bolt x3 at 60 = 180, 18 off, 18 percent tax on 162 = 29.16.
  const bolt: ReturnableLine = { quantity: 3, returnedQuantity: 0, lineGross: 180, lineDiscount: 18, lineTax: 29.16, returnedNet: 0, returnedTax: 0 };
  // Nut x3 at 5 = 15, 1 off, no tax: thirds of 14.00 do not divide evenly.
  const nut: ReturnableLine = { quantity: 3, returnedQuantity: 0, lineGross: 15, lineDiscount: 1, lineTax: 0, returnedNet: 0, returnedTax: 0 };
  it('values part of a line as its share of the price after discount, and of the tax', () => {
    expect(returnAmounts(bolt, 1)).toEqual({ net: 54, tax: 9.72, total: 63.72 });
    expect(returnAmounts(nut, 1)).toEqual({ net: 4.67, tax: 0, total: 4.67 });
  });
  it('takes what is left of the line when everything left is returned, so the parts add up exactly', () => {
    const first = returnAmounts(nut, 1);
    const afterOne: ReturnableLine = { ...nut, returnedQuantity: 1, returnedNet: first.net };
    const second = returnAmounts(afterOne, 1);
    const afterTwo: ReturnableLine = { ...nut, returnedQuantity: 2, returnedNet: first.net + second.net };
    const last = returnAmounts(afterTwo, 1);
    expect(first.total + second.total + last.total).toBeCloseTo(14, 10);
    expect(last.total).toBe(4.66);
    expect(returnAmounts(bolt, 3)).toEqual({ net: 162, tax: 29.16, total: 191.16 });
  });
  it('is worth nothing for zero, and is capped at what is left', () => {
    expect(returnAmounts(bolt, 0).total).toBe(0);
    expect(returnAmounts(bolt, -2).total).toBe(0);
    expect(returnAmounts(bolt, 9)).toEqual(returnAmounts(bolt, 3));
    expect(returnable({ ...bolt, returnedQuantity: 3 })).toBe(0);
    expect(returnable({ ...bolt, returnedQuantity: 1.5 })).toBe(1.5);
  });
  it('first cancels what is owed, then refunds the rest', () => {
    expect(splitReturn(50, 30)).toEqual({ applied: 30, refund: 20 });
    expect(splitReturn(10, 30)).toEqual({ applied: 10, refund: 0 });
    expect(splitReturn(10, 0)).toEqual({ applied: 0, refund: 10 });
    expect(splitReturn(4.67, 14)).toEqual({ applied: 4.67, refund: 0 });
  });
});
