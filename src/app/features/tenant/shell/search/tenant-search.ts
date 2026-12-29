export type TenantSearchKind = 'page' | 'action' | 'product' | 'contact' | 'bill';

export interface TenantSearchItem {
  id: string;
  kind: TenantSearchKind;
  label: string;
  /** Second line under the label. */
  detail: string;
  /** Extra words that match the query but are not shown. */
  keywords: string;
  icon: string;
  /** App URL to open, with the workspace in front. Empty for an action that runs code instead. */
  url: string;
  queryParams?: Record<string, string>;
  /** What an action does when it is chosen. */
  run?: () => void;
}

export const KIND_LABELS: Record<TenantSearchKind, string> = {
  page: 'Page',
  action: 'Action',
  product: 'Product',
  contact: 'Contact',
  bill: 'Bill'
};

function score(item: TenantSearchItem, needle: string): number {
  const label = item.label.toLowerCase();
  const extra = `${item.detail} ${item.keywords} ${KIND_LABELS[item.kind]}`.toLowerCase();
  if (label.startsWith(needle)) return 0;
  if (label.split(/[\s\-/]+/).some(word => word.startsWith(needle))) return 1;
  if (label.includes(needle)) return 2;
  if (extra.includes(needle)) return 3;
  return -1;
}

/**
 * Local items (pages and actions) matching every word of the query, best first. Ties keep the order of `items`.
 * An empty query returns the pages and actions in their own order, so the palette opens as a list of places to go.
 */
export function searchLocal(items: readonly TenantSearchItem[], query: string, limit = 8): TenantSearchItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return items.slice(0, limit);
  }
  return items
    .map((item, index) => {
      const scores = words.map(word => score(item, word));
      return { item, index, rank: scores.includes(-1) ? -1 : Math.max(...scores) };
    })
    .filter(entry => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(entry => entry.item);
}
