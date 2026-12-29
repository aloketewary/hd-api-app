import { PlatformTenant } from '../platform.service';

export type SearchKind = 'page' | 'action' | 'workspace' | 'subscription';

export interface SearchItem {
  id: string;
  kind: SearchKind;
  label: string;
  /** Second line under the label. */
  detail: string;
  /** Extra words that match the query but are not shown. */
  keywords: string;
  /** App URL to open, without the query string. */
  url: string;
  queryParams?: Record<string, string>;
  icon: string;
}

export const KIND_LABELS: Record<SearchKind, string> = {
  page: 'Page',
  action: 'Action',
  workspace: 'Workspace',
  subscription: 'Subscription'
};

export const PAGE_ITEMS: readonly SearchItem[] = [
  { id: 'page:dashboard', kind: 'page', label: 'Overview', detail: 'Totals and recent workspaces', keywords: 'dashboard home totals', url: '/platform/dashboard', icon: 'th-large' },
  { id: 'page:workspaces', kind: 'page', label: 'Workspaces', detail: 'Search, suspend and activate', keywords: 'tenants companies', url: '/platform/workspaces', icon: 'building' },
  { id: 'page:subscriptions', kind: 'page', label: 'Subscriptions', detail: 'Plans and the state of each workspace', keywords: 'plans billing trial', url: '/platform/subscriptions', icon: 'credit-card' },
  { id: 'page:admins', kind: 'page', label: 'Platform admins', detail: 'Who can use this dashboard', keywords: 'super admin team access people', url: '/platform/admins', icon: 'shield' },
  { id: 'action:create', kind: 'action', label: 'Create workspace', detail: 'Add a company and invite its admin', keywords: 'new add tenant', url: '/platform/workspaces', queryParams: { create: '1' }, icon: 'plus' },
  { id: 'action:add-admin', kind: 'action', label: 'Add platform admin', detail: 'Invite a colleague by email', keywords: 'new invite super admin', url: '/platform/admins', queryParams: { add: '1' }, icon: 'user-plus' }
];

/** Two entries per workspace: its row on the Workspaces page and its row on the Subscriptions page. */
export function workspaceItems(tenants: readonly PlatformTenant[]): SearchItem[] {
  return tenants.flatMap(tenant => {
    const keywords = `${tenant.slug} ${tenant.adminEmail ?? ''}`;
    return [
      { id: `ws:${tenant.slug}`, kind: 'workspace' as const, label: tenant.name, detail: `/${tenant.slug}`, keywords, url: '/platform/workspaces', queryParams: { q: tenant.slug }, icon: 'building' },
      { id: `sub:${tenant.slug}`, kind: 'subscription' as const, label: tenant.name, detail: `/${tenant.slug}`, keywords, url: '/platform/subscriptions', queryParams: { q: tenant.slug }, icon: 'credit-card' }
    ];
  });
}

function score(item: SearchItem, needle: string): number {
  const label = item.label.toLowerCase();
  const extra = `${item.detail} ${item.keywords} ${KIND_LABELS[item.kind]}`.toLowerCase();
  if (label.startsWith(needle)) return 0;
  if (label.split(/[\s\-/]+/).some(word => word.startsWith(needle))) return 1;
  if (label.includes(needle)) return 2;
  if (extra.includes(needle)) return 3;
  return -1;
}

/**
 * Items matching every word of the query, best first. Ties keep the order of `items`.
 * An empty query returns the pages and actions only, so the palette is not a wall of workspaces.
 */
export function searchItems(items: readonly SearchItem[], query: string, limit = 8): SearchItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return items.filter(item => item.kind === 'page' || item.kind === 'action').slice(0, limit);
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
