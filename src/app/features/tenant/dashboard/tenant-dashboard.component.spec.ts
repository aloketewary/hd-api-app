import { TestBed } from '@angular/core/testing';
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

  function create(permissions: string[], person: Partial<Profile> | null = profile): TenantDashboardComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: InventoryService, useValue: inventorySpy },
        {
          provide: AuthService,
          useValue: { can: (permission: string) => permissions.includes(permission), profile: () => person }
        },
        { provide: TenantService, useValue: { current: () => null, link: (path: string) => `/acme${path}` } }
      ]
    });
    return TestBed.runInInjectionContext(() => new TenantDashboardComponent());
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
