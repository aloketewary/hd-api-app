import { currencyPrefix, formatDateTime, numberFormatter } from '../../../core/format/display-format';
/** Two decimals with grouping, with the workspace's currency symbol in front when it has one. */
export const formatMoney = (value: number): string => `${currencyPrefix()}${formatPlainMoney(value)}`;
/** Two decimals with grouping and no symbol, for a table whose column heading already says it is money. */
export const formatPlainMoney = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : numberFormatter({ minimumFractionDigits: 2, maximumFractionDigits: 2 }, 'money').format(value);
export const formatQty = (value: number): string => numberFormatter({ maximumFractionDigits: 3 }, 'quantity').format(value);
export const formatStamp = (iso: string): string => formatDateTime(iso);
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
