const money = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const stamp = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Two decimals with grouping. A workspace has no currency yet, so none is shown. */
export const formatMoney = (value: number): string => money.format(value);
export const formatQty = (value: number): string => quantity.format(value);
export const formatStamp = (iso: string): string => stamp.format(new Date(iso));

/** Rounds to 2 places, half away from zero, like the database. */
export const round2 = (value: number): number => Math.sign(value) * Math.round(Math.abs(value) * 100 + 1e-9) / 100;

export interface LineAmounts {
  gross: number;
  discount: number;
  tax: number;
  total: number;
}

/** What one line comes to. Tax is added on top of the price after the discount, as the database does. */
export function lineAmounts(quantity: number, unitPrice: number, discount: number, taxRatePct: number): LineAmounts {
  const gross = round2(quantity * unitPrice);
  const off = round2(discount);
  const tax = round2(((gross - off) * taxRatePct) / 100);
  return { gross, discount: off, tax, total: round2(gross - off + tax) };
}

export interface CartTotals {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
}

export function cartTotals(lines: readonly LineAmounts[]): CartTotals {
  const sum = (pick: (line: LineAmounts) => number) => round2(lines.reduce((total, line) => total + pick(line), 0));
  return { subtotal: sum(l => l.gross), discountTotal: sum(l => l.discount), taxTotal: sum(l => l.tax), grandTotal: sum(l => l.total) };
}
