import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, Profile } from '../../../core/auth/auth.service';
import { DashboardKpis, DashboardService } from '../../../core/dashboard/dashboard.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { TenantDashboardComponent } from './tenant-dashboard.component';

describe('TenantDashboardComponent', () => {
  let data: jasmine.SpyObj<DashboardService>;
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
    data = jasmine.createSpyObj<DashboardService>('DashboardService', ['kpis', 'stockCostValue', 'movementSeries', 'recentActivity']);
    data.kpis.and.resolveTo(kpis);
    data.stockCostValue.and.resolveTo(null);
    data.movementSeries.and.resolveTo([]);
    data.recentActivity.and.resolveTo([]);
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

  it('shows a placeholder for the counter until billing exists', async () => {
    const host = await render(['bills.create', 'products.view']);
    expect(host.textContent).toContain('Today at the counter');
    expect(host.textContent).toContain('once billing is available');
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
