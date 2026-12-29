import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, Profile } from '../../../core/auth/auth.service';
import { DashboardKpis, DashboardService } from '../../../core/dashboard/dashboard.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { QuotesService } from '../quotes/quotes.service';
import { ReferralsService } from '../referrals/referrals.service';
import { TenantDashboardComponent } from './tenant-dashboard.component';

describe('TenantDashboardComponent', () => {
  let data: jasmine.SpyObj<DashboardService>;
  let quotes: jasmine.SpyObj<QuotesService>;
  let referrals: jasmine.SpyObj<ReferralsService>;
  const profile: Profile = {
    id: 'u1', email: 'a@shop.test', fullName: 'Asha Rao', roleId: 'r1', roleName: 'Warehouse', tenantId: 't1',
    permissions: ['stock.view', 'stock.manage']
  };
  const kpis: DashboardKpis = {
    products: 40, productsAdded30d: 3, variants: 55, locations: 3, stockValue: 120_500, lowVariants: 5, outVariants: 2
  };

  function configure(permissions: string[], person: Partial<Profile> | null = profile): void {
    TestBed.configureTestingModule({
      imports: [TenantDashboardComponent],
      providers: [
        provideRouter([]),
        { provide: DashboardService, useValue: data },
        { provide: QuotesService, useValue: quotes },
        { provide: ReferralsService, useValue: referrals },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission), profile: () => person } },
        { provide: TenantService, useValue: { current: () => null, link: (path: string) => `/acme${path}` } }
      ]
    });
  }
  function createFixture(permissions: string[], person: Partial<Profile> | null = profile) {
    configure(permissions, person);
    return TestBed.createComponent(TenantDashboardComponent);
  }
  async function render(permissions: string[]) {
    const fixture = createFixture(permissions);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  const flush = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(() => {
    data = jasmine.createSpyObj<DashboardService>('DashboardService', ['kpis', 'stockCostValue', 'movementSeries', 'recentActivity', 'salesSummary', 'salesSeries', 'topProducts', 'salesTarget']);
    quotes = jasmine.createSpyObj<QuotesService>('QuotesService', ['summary']);
    referrals = jasmine.createSpyObj<ReferralsService>('ReferralsService', ['summary']);
    referrals.summary.and.resolveTo({ owed: 55, parties: 2, openBills: 3 });
    quotes.summary.and.resolveTo({ pendingCount: 2, pendingValue: 1500, approvedCount: 1, approvedValue: 1000 });
    data.kpis.and.resolveTo(kpis);
    data.stockCostValue.and.resolveTo(null);
    data.movementSeries.and.resolveTo([]);
    data.recentActivity.and.resolveTo([]);
    data.salesSummary.and.resolveTo({ billsToday: 3, salesToday: 230, collectedToday: 200, salesYesterday: 100, creditOutstanding: 30 });
    data.salesSeries.and.resolveTo([{ day: '2027-01-01', sales: 100, bills: 1 }, { day: '2027-01-02', sales: 230, bills: 3 }]);
    data.salesTarget.and.resolveTo({ target: 1000, salesMonth: 713, dayOfMonth: 20, daysInMonth: 30 });
    data.topProducts.and.resolveTo([{ variantId: 'v1', productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 3, revenue: 180, bills: 2 }]);
  });

  it('shows the stock room cards with links to the filtered stock lists', async () => {
    const host = await render(['products.view', 'stock.view', 'stock.manage']);
    const cards = Array.from(host.querySelectorAll<HTMLElement>('.metric')).map(card => card.querySelector('dt')?.textContent?.trim());
    expect(cards).toEqual(['Out of stock', 'Low stock items', 'Active variants', 'Locations']);
    const values = Array.from(host.querySelectorAll('.metric dd')).map(item => item.textContent?.trim());
    expect(values).toEqual(['2', '5', '55', '3']);
    const out = host.querySelector<HTMLAnchorElement>('a.metric.is-bad');
    expect(out?.getAttribute('href')).toBe('/acme/home/stock?status=out');
    expect(host.querySelector<HTMLAnchorElement>('a.metric.is-warn')?.getAttribute('href')).toBe('/acme/home/stock?status=low');
  });

  it('asks only for the data its widgets need', async () => {
    await render(['products.view', 'stock.view', 'stock.manage']);
    expect(data.kpis).toHaveBeenCalledTimes(1);
    expect(data.movementSeries).toHaveBeenCalledWith(12);
    expect(data.recentActivity).toHaveBeenCalledWith(8);
    expect(data.stockCostValue).not.toHaveBeenCalled();
  });

  it('shows the overview with a formatted stock value and the cost card for people who may see cost', async () => {
    data.stockCostValue.and.resolveTo(80_000);
    const host = await render(['users.manage', 'products.view', 'stock.view', 'stock.manage', 'products.cost.view']);
    const text = host.textContent ?? '';
    expect(text).toContain('Stock value');
    expect(text).toContain('Stock cost');
    expect(text).toMatch(/120\.5k/i);
    expect(text).toContain('80,000');
    expect(data.stockCostValue).toHaveBeenCalled();
  });

  it('never asks for cost or stock numbers from someone without access', async () => {
    const host = await render(['products.view']);
    expect(data.kpis).toHaveBeenCalled();
    expect(data.stockCostValue).not.toHaveBeenCalled();
    expect(data.movementSeries).not.toHaveBeenCalled();
    expect(host.textContent).not.toMatch(/cost|buy price/i);
    expect(host.querySelector('.metric dt')?.textContent).toContain('Products');
  });

  it('shows the counter page with real sales, credit, top products and a New bill button', async () => {
    const host = await render(['bills.create', 'bills.view', 'products.view']);
    const labels = Array.from(host.querySelectorAll('.metric dt')).map(item => item.textContent?.trim());
    expect(labels).toEqual(['Sales today', 'On credit', 'Ready to bill']);
    const text = host.textContent ?? '';
    expect(text).toContain('230.00');
    expect(text).toContain('3 bills · yesterday 100.00');
    expect(text).toContain('30.00');
    expect(text).toContain('Bolt 8 mm');
    expect(text).toContain('3 pc sold in 2 bills');
    expect(host.querySelector<HTMLAnchorElement>('a.new-bill')?.getAttribute('href')).toBe('/acme/home/new-bill');
    expect(data.salesSummary).toHaveBeenCalledTimes(1);
    expect(data.salesSeries).toHaveBeenCalledWith(14);
    expect(data.topProducts).toHaveBeenCalledWith(30, 5);
    expect(text).not.toContain('once billing is available');
  });

  it('shows the monthly target gauge to people who read bills, and asks for it once', async () => {
    const host = await render(['quotes.approve', 'bills.view', 'products.view']);
    expect(host.textContent).toContain('Monthly target');
    expect(host.textContent).toContain('71.3%');
    expect(host.textContent).toContain('ahead of pace');
    expect(host.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toContain('71.3% of the monthly target');
    expect(data.salesTarget).toHaveBeenCalledTimes(1);
  });
  it('hides the gauge when no target is shown to someone who cannot set one, and offers the link to someone who can', async () => {
    data.salesTarget.and.resolveTo({ target: null, salesMonth: 0, dayOfMonth: 1, daysInMonth: 30 });
    const host = await render(['quotes.approve', 'bills.view', 'products.view']);
    expect(host.textContent).not.toContain('Monthly target');
    TestBed.resetTestingModule();
    const manager = await render(['bills.view', 'products.view', 'settings.manage']);
    expect(manager.textContent).toContain('No monthly sales target to show.');
    expect(manager.querySelector<HTMLAnchorElement>('a[href="/acme/home/settings/business"]')).not.toBeNull();
  });
  it('shows the referral fees owed to people who may see them, linking to the referrals page', async () => {
    const host = await render(['quotes.approve', 'referrals.view', 'bills.view']);
    const labels = Array.from(host.querySelectorAll('.metric dt')).map(item => item.textContent?.trim());
    expect(labels).toContain('Referral fees owed');
    expect(host.textContent).toContain('55.00');
    expect(host.textContent).toContain('2 contractors, 3 bills');
    expect(host.querySelector<HTMLAnchorElement>('a.metric[href="/acme/home/referrals"]')).not.toBeNull();
    expect(referrals.summary).toHaveBeenCalledTimes(1);
  });
  it('does not ask for referral fees when the person has no referral permission', async () => {
    await render(['quotes.approve', 'bills.view']);
    expect(referrals.summary).not.toHaveBeenCalled();
  });
  it('shows the sales person quotations waiting and approved, with links to those lists', async () => {
    const host = await render(['quotes.create', 'products.view', 'stock.view']);
    const labels = Array.from(host.querySelectorAll('.metric dt')).map(item => item.textContent?.trim());
    expect(labels.slice(0, 2)).toEqual(['Waiting for approval', 'Ready to bill']);
    const values = Array.from(host.querySelectorAll('.metric dd')).map(item => item.textContent?.trim());
    expect(values.slice(0, 2)).toEqual(['2', '1']);
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('a.metric')).map(link => link.getAttribute('href'));
    expect(links.slice(0, 2)).toEqual(['/acme/home/quotes?status=pending', '/acme/home/quotes?status=approved']);
    expect(host.textContent).toContain('2 quotations, 1,500.00');
    expect(host.textContent).toContain('1 quotation, 1,000.00');
    expect(quotes.summary).toHaveBeenCalledTimes(1);
    expect(data.salesSummary).not.toHaveBeenCalled();
  });

  it('does not ask for quotations from someone who has nothing to do with them', async () => {
    await render(['users.manage', 'stock.view', 'products.view']);
    expect(quotes.summary).not.toHaveBeenCalled();
  });

  it('shows an error in the quotation widgets without breaking the rest', async () => {
    spyOn(console, 'error');
    quotes.summary.and.rejectWith(new Error('offline'));
    const host = await render(['quotes.create', 'products.view']);
    expect(host.textContent).toContain('Unavailable');
    expect(host.textContent).toContain('Quotations could not be loaded.');
  });

  it('sends the credit card to the credit page for people who may see credit, and to the bills otherwise', async () => {
    const withCredit = await render(['bills.create', 'bills.view', 'khata.view']);
    const hrefOf = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLAnchorElement>('a.metric')).find(link => link.textContent?.includes('On credit'))?.getAttribute('href');
    expect(hrefOf(withCredit)).toBe('/acme/home/credit');
    TestBed.resetTestingModule();
    expect(hrefOf(await render(['bills.create', 'bills.view']))).toBe('/acme/home/bills');
  });

  it('never asks for sales from someone who cannot read bills', async () => {
    const host = await render(['stock.view', 'stock.manage', 'products.view']);
    expect(data.salesSummary).not.toHaveBeenCalled();
    expect(data.salesSeries).not.toHaveBeenCalled();
    expect(data.topProducts).not.toHaveBeenCalled();
    expect(host.querySelector('a.new-bill')).toBeNull();
    expect(host.textContent).not.toContain('Sales today');
  });

  it('reloads only the sales chart for the range picked', async () => {
    const host = await render(['bills.create', 'bills.view']);
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.range button'));
    expect(buttons.map(button => button.textContent?.trim())).toEqual(['7 days', '14 days', '30 days']);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    buttons[0].click();
    await flush();
    expect(data.salesSeries).toHaveBeenCalledWith(7);
    expect(data.salesSummary).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Last 7 days');
  });

  it('shows an error in the sales widgets without breaking the rest', async () => {
    spyOn(console, 'error');
    data.salesSummary.and.rejectWith(new Error('offline'));
    data.topProducts.and.rejectWith(new Error('offline'));
    const host = await render(['bills.view', 'bills.create', 'products.view']);
    expect(host.textContent).toContain('Unavailable');
    expect(host.textContent).toContain('Top products could not be loaded.');
    expect(host.textContent).toContain('Products');
    expect(host.querySelectorAll('.metric').length).toBe(3);
  });

  it('shows loading placeholders while numbers are pending', () => {
    data.kpis.and.returnValue(new Promise<DashboardKpis>(() => undefined));
    const fixture = createFixture(['stock.view']);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('.metric dd[aria-busy="true"]')).not.toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Loading');
  });

  it('keeps working when one widget fails to load', async () => {
    spyOn(console, 'error');
    data.kpis.and.rejectWith(new Error('offline'));
    const host = await render(['stock.view', 'stock.manage', 'products.view']);
    expect(host.textContent).toContain('Unavailable');
    expect(host.textContent).toContain('Stock counts could not be loaded. Open Stock to see the list.');
    expect(data.recentActivity).toHaveBeenCalled();
    expect(host.textContent).toContain('No stock changes yet.');
  });

  it('lists the pages a person may open', async () => {
    const host = await render(['stock.view', 'stock.manage']);
    expect(host.querySelector<HTMLAnchorElement>('.tile')?.getAttribute('href')).toContain('/acme/home/');
  });

  it('greets by name, or by a plain welcome while the profile is still loading', async () => {
    configure([]);
    expect(TestBed.createComponent(TenantDashboardComponent).componentInstance.greeting()).toBe('Welcome, Asha Rao');
    TestBed.resetTestingModule();
    configure([], null);
    expect(TestBed.createComponent(TenantDashboardComponent).componentInstance.greeting()).toBe('Welcome');
    await flush();
  });

  it('leaves out the role sentence when no role name is known', () => {
    configure([], { roleName: '  ' });
    expect(TestBed.createComponent(TenantDashboardComponent).componentInstance.roleIntro()).toBe('');
    TestBed.resetTestingModule();
    configure([], { roleName: 'Staff' });
    expect(TestBed.createComponent(TenantDashboardComponent).componentInstance.roleIntro()).toBe('Your role is Staff.');
  });

  it('reloads the chart for the time range picked', async () => {
    const host = await render(['products.view', 'stock.view', 'stock.manage']);
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.range button'));
    expect(buttons.map(button => button.textContent?.trim())).toEqual(['6 months', '12 months', '24 months']);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    buttons[0].click();
    await flush();
    expect(data.movementSeries).toHaveBeenCalledWith(6);
    expect(host.textContent).toContain('Last 6 months');
  });

  it('keeps the greeting and the cards together in one hero row', async () => {
    const host = await render(['products.view', 'stock.view', 'stock.manage']);
    expect(host.querySelector('.hero app-platform-page-header')).not.toBeNull();
    expect(host.querySelectorAll('.hero .metric').length).toBe(4);
    expect(host.querySelectorAll('.grid .metric').length).toBe(0);
  });
});
