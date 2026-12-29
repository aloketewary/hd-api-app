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

  it('gives an administrator the overview, with sales, credit and stock cost', () => {
    const admin = holding('users.manage', 'roles.manage', 'products.view', 'products.manage', 'stock.view', 'stock.manage', 'products.cost.view', 'bills.view', 'bills.create');
    const result = resolveDashboard(admin);
    expect(result.layout.id).toBe('overview');
    expect(result.widgets.map(widget => widget.id)).toEqual([
      'kpi-sales-today', 'kpi-credit', 'kpi-stock-value', 'kpi-cost-value', 'kpi-low-stock', 'chart-sales', 'gauge-sales-target', 'top-products',
      'panel-quotes', 'panel-attention', 'chart-movements', 'list-activity'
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

  it('gives billing the counter page with sales, and no stock figures when stock is not theirs', () => {
    const billing = holding('bills.create', 'bills.view', 'quotes.create', 'khata.view', 'products.view');
    const result = resolveDashboard(billing);
    expect(result.layout.id).toBe('billing');
    expect(result.widgets.map(widget => widget.id)).toEqual(['kpi-sales-today', 'kpi-credit', 'kpi-quotes-approved', 'chart-sales', 'top-products']);
  });

  it('gives sales its own page with stock lookups', () => {
    const sales = holding('quotes.create', 'discounts.apply', 'products.view', 'stock.view');
    expect(resolveDashboard(sales).layout.id).toBe('sales');
    expect(ids(sales)).toEqual(['kpi-quotes-pending', 'kpi-quotes-approved', 'kpi-products', 'kpi-low-stock', 'panel-quotes', 'panel-attention']);
  });

  it('gives finance roles the finance page, with only what they may see', () => {
    const accountant = holding('khata.view', 'khata.collect', 'products.view', 'products.cost.view', 'reports.margin.view', 'bills.view', 'referrals.view');
    expect(resolveDashboard(accountant).layout.id).toBe('finance');
    expect(ids(accountant)).toEqual(['kpi-sales-today', 'kpi-credit', 'kpi-referrals-owed', 'kpi-products', 'chart-sales', 'gauge-sales-target', 'top-products', 'soon-finance']);
    const auditor = holding('khata.view', 'products.view', 'products.cost.view', 'stock.view', 'bills.view', 'reports.margin.view', 'referrals.view');
    expect(ids(auditor)).toEqual([
      'kpi-sales-today', 'kpi-credit', 'kpi-referrals-owed', 'kpi-stock-value', 'kpi-cost-value', 'kpi-products', 'chart-sales', 'gauge-sales-target', 'top-products', 'soon-finance', 'chart-movements'
    ]);
  });

  it('hides every sales widget from someone who cannot read bills', () => {
    const noBills = holding('users.manage', 'stock.view', 'products.view');
    for (const id of ['kpi-sales-today', 'kpi-credit', 'chart-sales', 'gauge-sales-target', 'top-products']) {
      expect(ids(noBills)).not.toContain(id);
    }
    expect(sourcesOf(resolveDashboard(noBills).widgets)).not.toContain('salesSummary');
  });

  it('falls back to the basic page and shows nothing a person cannot open', () => {
    const nobody = resolveDashboard(holding());
    expect(nobody.layout.id).toBe('basic');
    expect(nobody.widgets).toEqual([]);
  });

  it('shows quotation numbers to people who make, approve or bill quotations, and to nobody else', () => {
    expect(ids(holding('quotes.create', 'products.view'))).toContain('kpi-quotes-pending');
    expect(ids(holding('bills.create', 'bills.view'))).not.toContain('kpi-quotes-pending');
    expect(ids(holding('bills.create', 'bills.view'))).toContain('kpi-quotes-approved');
    expect(ids(holding('users.manage', 'stock.view', 'products.view'))).not.toContain('panel-quotes');
    expect(sourcesOf(resolveDashboard(holding('quotes.create')).widgets)).toContain('quotesSummary');
  });

  it('lists each data source once', () => {
    const widgets = resolveDashboard(holding('users.manage', 'stock.view', 'products.view')).widgets;
    expect(sourcesOf(widgets)).toEqual(['kpis', 'movements', 'activity']);
    const withBills = resolveDashboard(holding('users.manage', 'stock.view', 'bills.view')).widgets;
    expect(sourcesOf(withBills)).toEqual(['salesSummary', 'kpis', 'salesSeries', 'salesTarget', 'topProducts', 'movements', 'activity']);
    expect(sourcesOf([])).toEqual([]);
  });
  it('shows the referral fees owed only to people who hold a referral permission', () => {
    expect(ids(holding('users.manage', 'referrals.view'))).toContain('kpi-referrals-owed');
    expect(ids(holding('users.manage', 'referrals.manage'))).toContain('kpi-referrals-owed');
    expect(ids(holding('users.manage', 'bills.view', 'quotes.approve'))).not.toContain('kpi-referrals-owed');
    expect(sourcesOf(resolveDashboard(holding('users.manage', 'referrals.view')).widgets)).toContain('referralsSummary');
  });
});
