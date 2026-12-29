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
  return null;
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
  return null;
}
