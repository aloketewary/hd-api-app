import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { PartyReferralsComponent } from './party-referrals.component';
import { PartyReferrals, ReferralsService } from './referrals.service';
describe('PartyReferralsComponent', () => {
  let referrals: jasmine.SpyObj<ReferralsService>;
  let notifier: jasmine.SpyObj<Notifier>;
  const data: PartyReferrals = {
    party: { id: 'p1', name: 'Raju', phone: '98300', city: 'Pune' }, owed: 50, paid: 10, overpaid: 0,
    fees: [{ id: 'f1', billId: 'b1', billNumber: 'MS/2026-27/00001', billedAt: '2027-01-02T09:00:00Z', location: 'Main store', amount: 60, paid: 10, status: 'part paid' }],
    payouts: []
  };
  function create(permissions: string[] = ['referrals.manage']): PartyReferralsComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: ReferralsService, useValue: referrals },
        { provide: Notifier, useValue: notifier },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'p1' } } } }
      ]
    });
    return TestBed.runInInjectionContext(() => new PartyReferralsComponent());
  }
  beforeEach(() => {
    referrals = jasmine.createSpyObj<ReferralsService>('ReferralsService', ['getParty', 'pay']);
    referrals.getParty.and.resolveTo(data);
    referrals.pay.and.resolveTo('o1');
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });
  it('loads the contractor and says when they are not there', async () => {
    const component = create();
    await component.load();
    expect(referrals.getParty).toHaveBeenCalledWith('p1');
    expect(component.data?.owed).toBe(50);
    referrals.getParty.and.resolveTo(null);
    await component.load();
    expect(component.notFound).toBeTrue();
  });
  it('lets only people with referrals.manage pay', () => {
    expect(create(['referrals.manage']).canPay).toBeTrue();
    TestBed.resetTestingModule();
    expect(create(['referrals.view']).canPay).toBeFalse();
  });
  it('starts the payout at what is owed and refuses more than that', async () => {
    const component = create();
    await component.load();
    component.openPay();
    expect(component.amount).toBe(50);
    expect(component.payProblems).toEqual([]);
    component.setAmount('50.01');
    expect(component.payProblems).toEqual(['That is more than is owed (50.00).']);
    component.setAmount('0');
    expect(component.payProblems).toEqual(['Enter an amount above zero.']);
    component.setAmount('');
    expect(component.payProblems).toEqual(['Enter an amount above zero.']);
  });
  it('pays out, closes the dialog and reloads', async () => {
    const component = create();
    await component.load();
    component.openPay();
    component.setAmount('20');
    component.mode = 'upi';
    component.reference = ' UTR1 ';
    await component.confirmPay();
    expect(referrals.pay).toHaveBeenCalledOnceWith(jasmine.objectContaining({ partyId: 'p1', mode: 'upi', amount: 20, reference: 'UTR1', note: '' }));
    expect(component.payOpen).toBeFalse();
    expect(notifier.info).toHaveBeenCalledWith('20.00 paid to Raju.');
    expect(referrals.getParty).toHaveBeenCalledTimes(2);
  });
  it('keeps the request id when asking again with the same payout, and shows the database sentence on a refusal', async () => {
    spyOn(console, 'error');
    referrals.pay.and.rejectWith({ code: 'P0001', message: 'The amount is more than is owed (50.00).' });
    const component = create();
    await component.load();
    component.openPay();
    await component.confirmPay();
    await component.confirmPay();
    const [first, second] = referrals.pay.calls.allArgs().map(args => args[0].requestId);
    expect(first).toBe(second);
    expect(component.payError).toBe('The amount is more than is owed (50.00).');
    expect(component.payOpen).toBeTrue();
    component.setAmount('10');
    await component.confirmPay();
    expect(referrals.pay.calls.mostRecent().args[0].requestId).not.toBe(first);
  });
});
