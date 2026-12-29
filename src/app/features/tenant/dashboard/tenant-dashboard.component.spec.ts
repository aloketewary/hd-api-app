import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, Profile } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { InventoryService, StockSummary } from '../inventory/inventory.service';
import { TenantDashboardComponent } from './tenant-dashboard.component';

describe('TenantDashboardComponent', () => {
  let inventorySpy: jasmine.SpyObj<InventoryService>;

  const profile: Profile = {
    id: 'u1', email: 'a@shop.test', fullName: 'Asha Rao', roleId: 'r1', roleName: 'Manager', tenantId: 't1',
    permissions: ['stock.view']
  };

  function configure(permissions: string[], person: Partial<Profile> | null = profile): void {
    TestBed.configureTestingModule({
      imports: [TenantDashboardComponent],
      providers: [
        provideRouter([]),
        { provide: InventoryService, useValue: inventorySpy },
        {
          provide: AuthService,
          useValue: { can: (permission: string) => permissions.includes(permission), profile: () => person }
        },
        { provide: TenantService, useValue: { current: () => null, link: (path: string) => `/acme${path}` } }
      ]
    });
  }

  function create(permissions: string[], person: Partial<Profile> | null = profile): TenantDashboardComponent {
    configure(permissions, person);
    return TestBed.runInInjectionContext(() => new TenantDashboardComponent());
  }

  function createFixture(permissions: string[], person: Partial<Profile> | null = profile) {
    configure(permissions, person);
    return TestBed.createComponent(TenantDashboardComponent);
  }

  beforeEach(() => {
    inventorySpy = jasmine.createSpyObj<InventoryService>('InventoryService', ['summary']);
  });

  it('loads the stock counts for someone who can see stock', async () => {
    const counts: StockSummary = { outVariants: 2, lowVariants: 5, variants: 40, locations: 3 };
    inventorySpy.summary.and.resolveTo(counts);
    const component = create(['stock.view']);
    component.ngOnInit();
    await new Promise(resolve => setTimeout(resolve));
    expect(component.stock()).toEqual(counts);
    expect(component.stockError()).toBeFalse();
  });

  it('renders live metrics and links attention counts to filtered stock lists', async () => {
    const counts: StockSummary = { outVariants: 2, lowVariants: 5, variants: 40, locations: 3 };
    const permissions = ['stock.view', 'products.view'];
    inventorySpy.summary.and.resolveTo(counts);
    const fixture = createFixture(permissions, { ...profile, permissions });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const values = Array.from(host.querySelectorAll<HTMLElement>('.metric dd')).map(item => item.textContent?.trim());
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('.metric[href]'));
    expect(values).toEqual(['2', '5', '40', '3']);
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toBe('/acme/home/stock?status=out');
    expect(links[1].getAttribute('href')).toBe('/acme/home/stock?status=low');
    expect(host.textContent).toContain('Active variants');
    expect(host.textContent).toContain('Active locations');
    expect(host.textContent).not.toMatch(/cost|valuation|buy price/i);
  });

  it('hides inventory summary and skips its request without stock access', () => {
    const fixture = createFixture(['products.view']);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.inventory')).toBeNull();
    expect(inventorySpy.summary).not.toHaveBeenCalled();
  });

  it('shows a loading status while stock summary is pending', () => {
    inventorySpy.summary.and.returnValue(new Promise<StockSummary>(() => undefined));
    const fixture = createFixture(['stock.view']);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Loading stock counts.');
  });

  it('shows the stock summary error in the dashboard', async () => {
    spyOn(console, 'error');
    inventorySpy.summary.and.rejectWith(new Error('offline'));
    const fixture = createFixture(['stock.view']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent)
      .toContain('Stock counts could not be loaded.');
    expect(fixture.nativeElement.querySelector('.metrics')).toBeNull();
  });

  it('does not ask for stock counts from someone who cannot see stock', () => {
    const component = create(['products.view']);
    component.ngOnInit();
    expect(component.canSeeStock).toBeFalse();
    expect(inventorySpy.summary).not.toHaveBeenCalled();
  });

  it('shows an error state instead of a broken panel when the counts fail', async () => {
    inventorySpy.summary.and.rejectWith(new Error('offline'));
    const component = create(['stock.manage']);
    component.ngOnInit();
    await new Promise(resolve => setTimeout(resolve));
    expect(component.stock()).toBeNull();
    expect(component.stockError()).toBeTrue();
  });

  it('greets by name, or by a plain welcome while the profile is still loading', () => {
    expect(create([]).greeting()).toBe('Welcome, Asha Rao');
    TestBed.resetTestingModule();
    expect(create([], null).greeting()).toBe('Welcome');
  });

  it('leaves out the role sentence when no role name is known', () => {
    expect(create([], { roleName: '  ' }).roleIntro()).toBe('');
    TestBed.resetTestingModule();
    expect(create([], { roleName: 'Staff' }).roleIntro()).toBe('Your role is Staff.');
  });
});
