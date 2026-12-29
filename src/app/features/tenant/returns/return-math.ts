import { round2 } from '../billing/money';
/** The parts of a bill line a return needs. */
export interface ReturnableLine {
  quantity: number;
  returnedQuantity: number;
  lineGross: number;
  lineDiscount: number;
  lineTax: number;
  returnedNet: number;
  returnedTax: number;
}
export interface ReturnAmounts {
  net: number;
  tax: number;
  total: number;
}
/** How much of a line can still be returned. */
export const returnable = (line: ReturnableLine): number => Math.max(0, Math.round((line.quantity - line.returnedQuantity) * 1000) / 1000);
/**
 * What taking back `quantity` of a line is worth, as the database works it out: a share of the line's price after discount
 * and of its tax. Taking back all that is left takes whatever remains of the line, so the parts add up to the line exactly.
 */
export function returnAmounts(line: ReturnableLine, quantity: number): ReturnAmounts {
  const left = returnable(line);
  const q = Math.min(Math.max(0, quantity), left);
  if (q === 0) {
    return { net: 0, tax: 0, total: 0 };
  }
  const afterDiscount = line.lineGross - line.lineDiscount;
  const net = q === left ? round2(afterDiscount - line.returnedNet) : round2((afterDiscount * q) / line.quantity);
  const tax = q === left ? round2(line.lineTax - line.returnedTax) : round2((line.lineTax * q) / line.quantity);
  return { net, tax, total: round2(net + tax) };
}
/** A return first cancels what the customer still owes on the bill. Whatever is left is paid back. */
export function splitReturn(total: number, balance: number): { applied: number; refund: number } {
  const applied = round2(Math.min(total, Math.max(0, balance)));
  return { applied, refund: round2(total - applied) };
}
