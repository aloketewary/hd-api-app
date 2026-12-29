import { StockRow, formatQuantity } from '../inventory/inventory.service';
/** One line in the notifications menu or page: what happened, where, and which stock list to open. */
export interface Notice {
  /** Variant and location, which is unique per row. */
  id: string;
  tone: 'bad' | 'warn';
  /** A PrimeIcons name. */
  icon: string;
  title: string;
  detail: string;
  /** The status filter of the stock page that lists it. */
  status: 'out' | 'low';
}
/** Turns a stock row that is out or low into a notification. Rows that are fine are not notifications. */
export function toNotice(row: StockRow): Notice | null {
  if (row.status === 'ok') {
    return null;
  }
  const name = row.variantName ? `${row.productName} ${row.variantName}` : row.productName;
  const id = `${row.variantId}:${row.locationId}`;
  if (row.status === 'out') {
    return { id, tone: 'bad', icon: 'ban', status: 'out', title: `${name} is out of stock`, detail: `Nothing left at ${row.locationName}` };
  }
  return {
    id, tone: 'warn', icon: 'exclamation-triangle', status: 'low', title: `${name} is running low`,
    detail: `${formatQuantity(row.quantity)} ${row.unitSymbol} left at ${row.locationName}. Reorder at ${formatQuantity(row.reorderLevel)}.`
  };
}
export function toNotices(rows: readonly StockRow[]): Notice[] {
  return rows.map(toNotice).filter((notice): notice is Notice => notice !== null);
}
