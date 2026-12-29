import { LAYOUTS, WIDGETS, resolveDashboard, sourcesOf } from './dashboard-layout';

const holding = (...permissions: string[]) => (permission: string) => permissions.includes(permission);
const ids = (can: (permission: string) => boolean) => resolveDashboard(can).widgets.map(widget => widget.id);

describe('dashboard layouts', () => {
  it('only names widgets that exist, and every widget id is unique', () => {
    const known = WIDGETS.map(widget => widget.id);
    expect(new Set(known).size).toBe(known.length);
    for (const layout of LAYOUTS) {
      for (const id of layout.widgets) {
        expect(known).withContext(`${layout.id} lists ${id}`).toContain(id);
      }
    }
  });

  it('ends with a layout that fits everyone', () => {
    expect(LAYOUTS[LAYOUTS.length - 1].matches).toEqual([]);
  });

  it('gives an administrator the overview, including stock cost', () => {
    const admin = holding('users.manage', 'roles.manage', 'products.view', 'products.manage', 'stock.view', 'stock.manage', 'products.cost.view');
    const result = resolveDashboard(admin);
    expect(result.layout.id).toBe('overview');
    expect(result.widgets.map(widget => widget.id)).toEqual([
      'kpi-products', 'kpi-stock-value', 'kpi-cost-value', 'kpi-low-stock', 'chart-movements', 'list-activity', 'panel-attention'
    ]);
  });

  it('leaves stock cost off the overview of a manager without products.cost.view', () => {
    const manager = holding('quotes.approve', 'products.view', 'stock.view', 'stock.manage');
    expect(resolveDashboard(manager).layout.id).toBe('overview');
    expect(ids(manager)).not.toContain('kpi-cost-value');
    expect(ids(manager)).toContain('kpi-stock-value');
  });

  it('gives the warehouse the stock room', () => {
    const warehouse = holding('products.view', 'stock.view', 'stock.manage');
    expect(resolveDashboard(warehouse).layout.id).toBe('warehouse');
    expect(ids(warehouse)).toEqual([
      'kpi-out-stock', 'kpi-low-stock', 'kpi-variants', 'kpi-locations', 'chart-movements', 'list-activity', 'panel-attention'
    ]);
  });

  it('gives billing a counter page with no stock figures when stock is not theirs', () => {
    const billing = holding('bills.create', 'quotes.create', 'khata.view', 'products.view');
    const result = resolveDashboard(billing);
    expect(result.layout.id).toBe('billing');
    expect(result.widgets.map(widget => widget.id)).toEqual(['soon-billing', 'kpi-products']);
  });

  it('gives sales its own page with stock lookups', () => {
    const sales = holding('quotes.create', 'discounts.apply', 'products.view', 'stock.view');
    expect(resolveDashboard(sales).layout.id).toBe('sales');
    expect(ids(sales)).toEqual(['soon-sales', 'kpi-products', 'kpi-low-stock', 'kpi-out-stock', 'panel-attention']);
  });

  it('gives finance roles the finance page, without stock cost when they cannot see stock', () => {
    const accountant = holding('khata.view', 'khata.collect', 'products.view', 'products.cost.view', 'reports.margin.view');
    expect(resolveDashboard(accountant).layout.id).toBe('finance');
    expect(ids(accountant)).toEqual(['kpi-products', 'soon-finance']);
    const auditor = holding('khata.view', 'products.view', 'products.cost.view', 'stock.view');
    expect(ids(auditor)).toEqual(['kpi-stock-value', 'kpi-cost-value', 'kpi-products', 'soon-finance', 'chart-movements']);
  });

  it('falls back to the basic page and shows nothing a person cannot open', () => {
    const nobody = resolveDashboard(holding());
    expect(nobody.layout.id).toBe('basic');
    expect(nobody.widgets).toEqual([]);
  });

  it('lists each data source once', () => {
    const widgets = resolveDashboard(holding('users.manage', 'stock.view', 'products.view')).widgets;
    expect(sourcesOf(widgets)).toEqual(['kpis', 'movements', 'activity']);
    expect(sourcesOf([])).toEqual([]);
  });
});
