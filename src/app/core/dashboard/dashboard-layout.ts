/**
 * What each kind of person sees on the tenant dashboard.
 *
 * A widget is a plain description: what it shows, which data source feeds it, and which permissions unlock it. There is
 * no logic in a definition, so the same shape can later be stored per workspace and edited by an administrator.
 * A layout is an ordered list of widget ids. The layout is chosen from permissions, not from role names, because roles
 * are editable. Widgets the person may not see are dropped from the chosen layout.
 */
export type DashboardSource = 'kpis' | 'costValue' | 'movements' | 'activity';
export type WidgetType = 'kpi' | 'movements' | 'activity' | 'attention' | 'soon';
export type KpiMetric = 'products' | 'stockValue' | 'costValue' | 'lowStock' | 'outStock' | 'variants' | 'locations';

export interface WidgetDef {
  id: string;
  type: WidgetType;
  title: string;
  /** Null for a widget that needs no data (the placeholder). */
  source: DashboardSource | null;
  /** The person needs ANY of these. Empty means everyone. */
  permissions: readonly string[];
  /** The person needs ALL of these as well. */
  requires?: readonly string[];
  /** Columns taken on a 4-column grid. */
  span: 1 | 2 | 4;
  metric?: KpiMetric;
  /** Text of a placeholder widget. */
  message?: string;
}

const STOCK = ['stock.view', 'stock.manage'] as const;

export const WIDGETS: readonly WidgetDef[] = [
  { id: 'kpi-products', type: 'kpi', title: 'Products', source: 'kpis', metric: 'products', span: 1,
    permissions: ['products.view', 'products.manage'] },
  { id: 'kpi-stock-value', type: 'kpi', title: 'Stock value', source: 'kpis', metric: 'stockValue', span: 1, permissions: STOCK },
  { id: 'kpi-cost-value', type: 'kpi', title: 'Stock cost', source: 'costValue', metric: 'costValue', span: 1,
    permissions: STOCK, requires: ['products.cost.view'] },
  { id: 'kpi-low-stock', type: 'kpi', title: 'Low stock items', source: 'kpis', metric: 'lowStock', span: 1, permissions: STOCK },
  { id: 'kpi-out-stock', type: 'kpi', title: 'Out of stock', source: 'kpis', metric: 'outStock', span: 1, permissions: STOCK },
  { id: 'kpi-variants', type: 'kpi', title: 'Active variants', source: 'kpis', metric: 'variants', span: 1, permissions: STOCK },
  { id: 'kpi-locations', type: 'kpi', title: 'Locations', source: 'kpis', metric: 'locations', span: 1, permissions: STOCK },
  { id: 'chart-movements', type: 'movements', title: 'Stock movement', source: 'movements', span: 4, permissions: STOCK },
  { id: 'list-activity', type: 'activity', title: 'Recent activity', source: 'activity', span: 2, permissions: STOCK },
  { id: 'panel-attention', type: 'attention', title: 'Needs attention', source: 'kpis', span: 2, permissions: STOCK },
  // TODO(billing): replace the two placeholders with real sales widgets when bills and quotations exist.
  { id: 'soon-billing', type: 'soon', title: 'Today at the counter', source: null, span: 4, permissions: ['bills.create'],
    message: 'Bills made today, takings and credit collected will appear here once billing is available.' },
  { id: 'soon-sales', type: 'soon', title: 'Your quotations', source: null, span: 4, permissions: ['quotes.create'],
    message: 'Open and approved quotations will appear here once quotations are available.' },
  { id: 'soon-finance', type: 'soon', title: 'Credit and margins', source: null, span: 4,
    permissions: ['khata.view', 'reports.margin.view'],
    message: 'Outstanding credit, referral fees and margins will appear here once billing is available.' }
];

export interface DashboardLayout {
  id: 'overview' | 'warehouse' | 'billing' | 'sales' | 'finance' | 'basic';
  /** Short label, shown as the page intro. */
  label: string;
  /** The layout fits a person who holds ANY of these. Empty matches everyone (the last layout). */
  matches: readonly string[];
  widgets: readonly string[];
}

/** Checked in order. The first layout that matches wins. */
export const LAYOUTS: readonly DashboardLayout[] = [
  { id: 'overview', label: 'Business overview', matches: ['users.manage', 'roles.manage', 'settings.manage', 'quotes.approve'],
    widgets: ['kpi-products', 'kpi-stock-value', 'kpi-cost-value', 'kpi-low-stock', 'chart-movements', 'list-activity',
      'panel-attention'] },
  { id: 'warehouse', label: 'Stock room', matches: ['stock.manage'],
    widgets: ['kpi-out-stock', 'kpi-low-stock', 'kpi-variants', 'kpi-locations', 'chart-movements', 'list-activity',
      'panel-attention'] },
  { id: 'billing', label: 'Counter', matches: ['bills.create'],
    widgets: ['soon-billing', 'kpi-products', 'kpi-low-stock', 'panel-attention'] },
  { id: 'sales', label: 'Sales', matches: ['quotes.create'],
    widgets: ['soon-sales', 'kpi-products', 'kpi-low-stock', 'kpi-out-stock', 'panel-attention'] },
  { id: 'finance', label: 'Finance', matches: ['khata.view', 'reports.margin.view'],
    widgets: ['kpi-stock-value', 'kpi-cost-value', 'kpi-products', 'soon-finance', 'chart-movements'] },
  { id: 'basic', label: 'Overview', matches: [],
    widgets: ['kpi-products', 'kpi-low-stock', 'kpi-out-stock', 'panel-attention'] }
];

export interface ResolvedDashboard {
  layout: DashboardLayout;
  widgets: WidgetDef[];
}

const canSee = (widget: WidgetDef, can: (permission: string) => boolean): boolean =>
  (widget.permissions.length === 0 || widget.permissions.some(can)) && (widget.requires ?? []).every(can);

/** The first layout that fits the person's permissions, with the widgets they may not see removed. */
export function resolveDashboard(can: (permission: string) => boolean): ResolvedDashboard {
  const layout = LAYOUTS.find(item => item.matches.length === 0 || item.matches.some(can)) ?? LAYOUTS[LAYOUTS.length - 1];
  const widgets = layout.widgets
    .map(id => WIDGETS.find(widget => widget.id === id))
    .filter((widget): widget is WidgetDef => !!widget && canSee(widget, can));
  return { layout, widgets };
}

/** The data sources the widgets need, each once. */
export function sourcesOf(widgets: readonly WidgetDef[]): DashboardSource[] {
  return [...new Set(widgets.map(widget => widget.source).filter((source): source is DashboardSource => source !== null))];
}
