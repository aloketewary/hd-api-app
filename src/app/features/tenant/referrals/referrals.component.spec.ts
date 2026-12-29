import { TestBed } from '@angular/core/testing';
import { TenantService } from '../../../core/tenant/tenant.service';
import { ReferralsComponent } from './referrals.component';
import { ReferralPartyPage, ReferralsService } from './referrals.service';
describe('ReferralsComponent', () => {
  let referrals: jasmine.SpyObj<ReferralsService>;
  const page: ReferralPartyPage = { rows: [{ partyId: 'p1', name: 'Raju', phone: '', city: '', owed: 45, paid: 5, openBills: 2 }], total: 40, totalOwed: 900 };
  function create(): ReferralsComponent {
    TestBed.configureTestingModule({
      providers: [{ provide: ReferralsService, useValue: referrals }, { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } }]
    });
    return TestBed.runInInjectionContext(() => new ReferralsComponent());
  }
  beforeEach(() => {
    referrals = jasmine.createSpyObj<ReferralsService>('ReferralsService', ['listParties']);
    referrals.listParties.and.resolveTo(page);
  });
  it('loads the first page with the total owed', async () => {
    const component = create();
    await component.load();
    expect(referrals.listParties).toHaveBeenCalledWith('', 25, 0);
    expect(component.rows.length).toBe(1);
    expect(component.totalOwed).toBe(900);
    expect(component.from).toBe(1);
    expect(component.to).toBe(25);
  });
  it('pages forward and back', async () => {
    const component = create();
    await component.load();
    component.page(1);
    expect(referrals.listParties.calls.mostRecent().args[2]).toBe(25);
    component.page(-1);
    component.page(-1);
    expect(referrals.listParties.calls.mostRecent().args[2]).toBe(0);
  });
  it('shows an error when loading fails', async () => {
    spyOn(console, 'error');
    referrals.listParties.and.rejectWith(new Error('offline'));
    const component = create();
    await component.load();
    expect(component.loadError).toBe('Referral fees could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });
});
