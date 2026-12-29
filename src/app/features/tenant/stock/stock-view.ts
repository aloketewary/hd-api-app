import { MAX_MONEY, MAX_QUANTITY, amountLimitMessage } from '../../../core/validators';
import { StockStatus } from '../inventory/inventory.service';

/** The status filter on the Stock page. "all" lists every row, with the rows that need attention first. */
export type StockFilterStatus = 'all' | 'out' | 'low';

export const STOCK_FILTERS: readonly { value: StockFilterStatus; label: string }[] = [
  { value: 'all', label: 'All stock' },
  { value: 'out', label: 'Out of stock' },
  { value: 'low', label: 'Low' }
];

/** Reads ?status= from the address. Anything unknown means "all", so a bad link still shows the page. */
export function statusFromParam(value: string | null | undefined): StockFilterStatus {
  return value === 'out' || value === 'low' ? value : 'all';
}

/** The words shown on a status badge. The text carries the meaning, so colour is never the only cue. */
export function statusText(status: StockStatus): string {
  switch (status) {
    case 'out':
      return 'Out of stock';
    case 'low':
      return 'Low stock';
    default:
      return 'In stock';
  }
}

/** The one-line explanation shown under a status badge, so people know why a row was flagged. */
export function statusReason(status: StockStatus, quantity: number, reorderLevel: number): string {
  if (status === 'out') {
    return reorderLevel > 0 ? `Nothing here. Reorder at ${reorderLevel}.` : 'Nothing here.';
  }
  if (status === 'low') {
    return `${quantity} left. Reorder at ${reorderLevel}.`;
  }
  return '';
}

/** Stock quantities are stored with at most 3 decimals and a ceiling. */
export function quantityLimit(number: number): string | null {
  return amountLimitMessage(number, MAX_QUANTITY, 3);
}
/**
 * Checks a counted quantity typed into a form. A blank field is not a number and is refused with a plain sentence.
 * @returns the message to show, or null when the value is a usable count
 */
export function countError(value: unknown): string | null {
  if (value === null || value === undefined || String(value).trim() === '') {
    return 'Enter the counted quantity.';
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 'Enter a number.';
  }
  if (number < 0) {
    return 'Cannot be negative.';
  }
  return quantityLimit(number);
}

/**
 * Checks a reorder level. The field is pre-filled with the current level, so it is always sent. Zero means
 * "not tracked here", which is what an unset level already means.
 * @returns the message to show, or null when the value is usable
 */
export function levelError(value: unknown): string | null {
  if (value === null || value === undefined || String(value).trim() === '') {
    return 'Enter a reorder level. Use 0 if you do not track it here.';
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 'Enter a number.';
  }
  if (number < 0) {
    return 'Cannot be negative.';
  }
  return quantityLimit(number);
}
/** What the amount typed while receiving stock means: the price of the whole batch, or of one unit. */
export type CostBasis = 'total' | 'unit';
const isBlank = (value: unknown): boolean => value === null || value === undefined || String(value).trim() === '';
/** A positive quantity to receive. */
export function receiveQuantityError(value: unknown): string | null {
  if (isBlank(value)) {
    return 'Enter the quantity that arrived.';
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 'Enter a number.';
  }
  return number > 0 ? quantityLimit(number) : 'Enter a quantity above zero.';
}
/** The cost is optional. When typed it must be a number that is not negative. */
export function receiveCostError(value: unknown): string | null {
  if (isBlank(value)) {
    return null;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 'Enter a number.';
  }
  return number < 0 ? 'Cannot be negative.' : amountLimitMessage(number, MAX_MONEY, 2);
}
/**
 * The price of ONE unit from what was typed. "total" divides what was paid by the quantity, so 2000 for 50 kg is 40 per kg.
 * Returns null while the amount or quantity is missing or unusable.
 */
export function unitCostFrom(basis: CostBasis, amount: unknown, quantity: unknown): number | null {
  if (isBlank(amount) || receiveCostError(amount) || receiveQuantityError(quantity)) {
    return null;
  }
  const value = Number(amount);
  return basis === 'unit' ? value : value / Number(quantity);
}
/**
 * The buy price after a batch arrives: the old price weighted by what is on hand, and the new price weighted by the batch.
 * Matches receive_stock in the database. With nothing on hand the new batch sets the price on its own.
 */
export function averageCost(onHand: number, currentCost: number, quantity: number, unitCost: number): number {
  const held = Math.max(onHand, 0);
  const average = held > 0 ? (held * currentCost + quantity * unitCost) / (held + quantity) : unitCost;
  return Math.round(average * 100 + 1e-9) / 100;
}
