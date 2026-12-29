/**
 * Every page of a workspace's signed-in area, in one list. The sidebar, the mobile drawer and the dashboard
 * shortcuts are all generated from it, so a new page needs one entry here and a route.
 * A person sees an item when they hold ANY of its permissions. Admin holds every permission, so an admin sees every
 * item. An item with no permissions is shown to everyone.
 */
export interface NavItem {
  id: string;
  label: string;
  /** Path below the workspace, such as /home/stock. Build the link with TenantService.link(). */
  path: string;
  /** A PrimeIcons name. */
  icon: string;
  group: NavGroupId;
  permissions: readonly string[];
  /** One sentence for the dashboard shortcut. */
  description: string;
}

export type NavGroupId = 'overview' | 'catalog' | 'inventory' | 'sales' | 'people' | 'workspace';

/** Primary holds the daily work. Secondary holds administration and sits apart at the foot of the sidebar. */
export type NavSection = 'primary' | 'secondary';

export interface NavGroup {
  id: NavGroupId;
  /** Null for the first group, which needs no heading. */
  label: string | null;
  section: NavSection;
  items: NavItem[];
}

const GROUP_LABELS: Record<NavGroupId, string | null> = {
  overview: null,
  catalog: 'Catalog',
  inventory: 'Inventory',
  sales: 'Sales',
  people: 'People',
  workspace: 'Workspace'
};

const GROUP_SECTIONS: Record<NavGroupId, NavSection> = {
  overview: 'primary',
  catalog: 'primary',
  inventory: 'primary',
  sales: 'primary',
  people: 'secondary',
  workspace: 'secondary'
};

export const TENANT_NAV: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', path: '/home/dashboard', icon: 'th-large', group: 'overview', permissions: [],
    description: 'What needs your attention today.' },
  { id: 'products', label: 'Products', path: '/home/products', icon: 'box', group: 'catalog',
    permissions: ['products.view', 'products.manage'], description: 'Items, variants, prices and Excel import.' },
  { id: 'units', label: 'Units', path: '/home/units', icon: 'calculator', group: 'catalog',
    permissions: ['products.view', 'products.manage'], description: 'Kilograms, dozens and the words your customers use.' },
  { id: 'stock', label: 'Stock', path: '/home/stock', icon: 'warehouse', group: 'inventory',
    permissions: ['stock.view', 'stock.manage'], description: 'Count, move and restock across every location.' },
  { id: 'locations', label: 'Locations', path: '/home/locations', icon: 'map-marker', group: 'inventory',
    permissions: ['locations.manage', 'stock.view', 'stock.manage'], description: 'Your stores and warehouses.' },
  { id: 'new-bill', label: 'New bill', path: '/home/new-bill', icon: 'plus-circle', group: 'sales',
    permissions: ['bills.create'], description: 'Sell at the counter.' },
  { id: 'bills', label: 'Bills', path: '/home/bills', icon: 'receipt', group: 'sales',
    permissions: ['bills.view', 'bills.create', 'bills.void'], description: 'Past bills, payments and voids.' },
  { id: 'returns', label: 'Returns', path: '/home/returns', icon: 'undo', group: 'sales',
    permissions: ['bills.view', 'bills.create', 'bills.void'], description: 'Items taken back, with credit notes and refunds.' },
  { id: 'new-quote', label: 'New quotation', path: '/home/new-quote', icon: 'file-edit', group: 'sales',
    permissions: ['quotes.create'], description: 'Promise a customer a price.' },
  { id: 'quotes', label: 'Quotations', path: '/home/quotes', icon: 'file', group: 'sales',
    permissions: ['quotes.create', 'quotes.approve', 'bills.create'], description: 'Approve quotations and bill the approved ones.' },
  { id: 'credit', label: 'Credit', path: '/home/credit', icon: 'wallet', group: 'sales',
    permissions: ['khata.view', 'khata.collect'], description: 'Who owes you money, and collecting it.' },
  { id: 'referrals', label: 'Referrals', path: '/home/referrals', icon: 'share-alt', group: 'sales',
    permissions: ['referrals.view', 'referrals.manage'], description: 'Private fees owed to contractors who refer customers.' },
  { id: 'parties', label: 'Contacts', path: '/home/parties', icon: 'address-book', group: 'sales',
    permissions: ['parties.manage'], description: 'Customers, contractors and suppliers.' },
  { id: 'users', label: 'People', path: '/home/users', icon: 'users', group: 'people',
    permissions: ['users.manage'], description: 'Invite your team and manage who can sign in.' },
  { id: 'roles', label: 'Roles', path: '/home/roles', icon: 'key', group: 'people',
    permissions: ['roles.manage'], description: 'Choose what each role can see and do.' },
  { id: 'billing-settings', label: 'Billing', path: '/home/billing-settings', icon: 'percentage', group: 'workspace',
    permissions: ['settings.manage'], description: 'GST number, financial year and time zone.' },
  { id: 'settings', label: 'Branding', path: '/home/settings', icon: 'palette', group: 'workspace',
    permissions: ['settings.manage'], description: 'Name, colour and logo of your workspace.' }
];

/** The items a person may open, given a permission check. */
export function visibleNav(can: (permission: string) => boolean, items: readonly NavItem[] = TENANT_NAV): NavItem[] {
  return items.filter(item => item.permissions.length === 0 || item.permissions.some(can));
}

/** Items arranged under their group headings, empty groups left out. */
export function groupNav(items: readonly NavItem[]): NavGroup[] {
  const order = Object.keys(GROUP_LABELS) as NavGroupId[];
  return order
    .map(id => ({ id, label: GROUP_LABELS[id], section: GROUP_SECTIONS[id], items: items.filter(item => item.group === id) }))
    .filter(group => group.items.length > 0);
}

/** Groups split into the primary menu and the secondary (administration) menu, each in its original order. */
export function splitNav(groups: readonly NavGroup[]): { primary: NavGroup[]; secondary: NavGroup[] } {
  return {
    primary: groups.filter(group => group.section === 'primary'),
    secondary: groups.filter(group => group.section === 'secondary')
  };
}

/** Pages in TENANT_NAV that have no route yet. They stay out of the sidebar and dashboard until the page ships. */
export const PENDING_NAV_IDS: ReadonlySet<string> = new Set();

/** The pages a person may open and that exist today. Use it for the sidebar, drawer and dashboard shortcuts. */
export function availableNav(can: (permission: string) => boolean): NavItem[] {
  return visibleNav(can, TENANT_NAV.filter(item => !PENDING_NAV_IDS.has(item.id)));
}
