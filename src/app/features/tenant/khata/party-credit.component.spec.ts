import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { KhataService, PartyCredit } from './khata.service';
import { PartyCreditComponent } from './party-credit.component';

describe('PartyCreditComponent', () => {
  let khata: jasmine.SpyObj<KhataService>;
  let supabase: jasmine.SpyObj<SupabaseService>;
  let notifier: jasmine.SpyObj<Notifier>;
  const credit = (over: Partial<PartyCredit> = {}): PartyCredit => ({
    party: { id: 'p1', name: 'Ramesh', phone: '98200', city: 'Pune', gstin: '', isActive: true },
    openingBalance: 150, openingOpen: 150, openingAsOf: '2026-12-01', outstanding: 450,
    openBills: [{ id: 'b1', number: 'MS/2026-27/00001', createdAt: '2027-01-01T09:00:00Z', location: 'Main store', grandTotal: 500, paidTotal: 200, balance: 300 }],
    collections: [
      { id: 'c1', receivedAt: '2027-01-02T09:00:00Z', mode: 'upi', amount: 100, openingAmount: 0, reference: 'UTR1', note: '', status: 'final', voidReason: '', location: 'Main store', receivedBy: 'Counter A' },
      { id: 'c0', receivedAt: '2027-01-01T09:00:00Z', mode: 'cash', amount: 40, openingAmount: 0, reference: '', note: '', status: 'voided', voidReason: 'Twice', location: 'Main store', receivedBy: null }
    ],
    statement: [
      { at: '2026-12-01', kind: 'opening', label: 'Opening balance', debit: 150, credit: 0, billId: null, mode: null },
      { at: '2027-01-01T09:00:00Z', kind: 'bill', label: 'MS/2026-27/00001', debit: 300, credit: 0, billId: 'b1', mode: null }
    ],
    ...over
  });

  function create(permissions: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: KhataService, useValue: khata },
        { provide: SupabaseService, useValue: supabase },
        { provide: Notifier, useValue: notifier },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'p1' } } } }
      ]
    });
    return TestBed.createComponent(PartyCreditComponent);
  }
  async function render(permissions: string[]) {
    const fixture = create(permissions);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  const flush = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(() => {
    localStorage.removeItem('hd.bill-location');
    khata = jasmine.createSpyObj<KhataService>('KhataService', ['getPartyCredit', 'collect', 'voidCollection', 'setOpeningBalance']);
    khata.getPartyCredit.and.resolveTo(credit());
    khata.collect.and.resolveTo('c9');
    khata.voidCollection.and.resolveTo();
    khata.setOpeningBalance.and.resolveTo();
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    supabase.rpc.and.resolveTo({ data: [{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Market store', kind: 'store' }], error: null } as any);
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });

  it('shows what the customer owes, the unpaid bills, the statement with a running balance, and the payments', async () => {
    const fixture = await render(['khata.view']);
    const text = fixture.nativeElement.textContent as string;
    expect(khata.getPartyCredit).toHaveBeenCalledWith('p1');
    expect(text).toContain('Ramesh');
    expect(text).toContain('450.00');
    expect(text).toContain('Opening balance 150.00 as of 2026-12-01');
    expect(text).toContain('MS/2026-27/00001');
    expect(fixture.componentInstance.statement.map(row => row.balance)).toEqual([150, 450]);
    expect(text).toContain('UPI (UTR1)');
    expect(text).toContain('Void: Twice');
  });

  it('offers collecting and voiding only to people who may collect', async () => {
    const viewer = await render(['khata.view']);
    expect(viewer.nativeElement.textContent).not.toContain('Collect a payment');
    expect(viewer.nativeElement.textContent).not.toContain('Pay this bill');
    TestBed.resetTestingModule();
    const collector = await render(['khata.view', 'khata.collect']);
    const text = collector.nativeElement.textContent as string;
    expect(text).toContain('Collect a payment');
    expect(text).toContain('Pay this bill');
    expect(text).toContain('Change opening balance');
  });

  it('says so when nothing is owed, and does not offer to collect', async () => {
    khata.getPartyCredit.and.resolveTo(credit({ outstanding: 0, openingBalance: 0, openingOpen: 0, openBills: [], statement: [], collections: [] }));
    const fixture = await render(['khata.collect']);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Owes nothing');
    expect(text).toContain('Add an opening balance');
    const collect = Array.from(fixture.nativeElement.querySelectorAll('p-button button')).find(button => (button as HTMLElement).textContent?.includes('Collect a payment')) as HTMLButtonElement;
    expect(collect.disabled).toBeTrue();
  });

  it('says so when the customer is not there, and when it cannot be loaded', async () => {
    khata.getPartyCredit.and.resolveTo(null);
    expect((await render([])).nativeElement.textContent).toContain('This customer was not found');
    TestBed.resetTestingModule();
    spyOn(console, 'error');
    khata.getPartyCredit.and.rejectWith(new Error('offline'));
    const fixture = await render([]);
    expect(fixture.componentInstance.loadError).toBe('The credit could not be loaded. Try again.');
  });

  describe('collecting', () => {
    async function opened(bill = false) {
      const fixture = await render(['khata.view', 'khata.collect']);
      const component = fixture.componentInstance;
      await component.openCollect(bill ? component.credit!.openBills[0] : null);
      return component;
    }

    it('starts with everything owed, in cash, at the first location', async () => {
      const component = await opened();
      expect(component.amount).toBe(450);
      expect(component.mode).toBe('cash');
      expect(component.locationId).toBe('l1');
      expect(component.applyTo).toBe('');
      expect(component.collectProblems).toEqual([]);
    });

    it('uses the location last used at the counter', async () => {
      localStorage.setItem('hd.bill-location', 'l2');
      expect((await opened()).locationId).toBe('l2');
    });

    it('starts with what one bill owes when it is chosen', async () => {
      const component = await opened(true);
      expect(component.applyTo).toBe('b1');
      expect(component.amount).toBe(300);
      expect(component.limit).toBe(300);
      component.applyTo = '';
      component.onApplyChange();
      expect(component.amount).toBe(450);
    });

    it('refuses nothing, too much, and no location', async () => {
      const component = await opened();
      component.setAmount('0');
      expect(component.collectProblems).toEqual(['Enter an amount above zero.']);
      component.setAmount('450.01');
      expect(component.collectProblems).toEqual(['That is more than the customer owes (450.00).']);
      component.locationId = '';
      component.setAmount('10');
      expect(component.collectProblems).toEqual(['Choose where the money was received.']);
      await component.confirmCollect();
      expect(khata.collect).not.toHaveBeenCalled();
    });

    it('records the payment, then reloads', async () => {
      const component = await opened();
      component.setAmount('100.005');
      component.mode = 'upi';
      component.reference = ' UTR9 ';
      component.note = ' Part ';
      await component.confirmCollect();
      expect(khata.collect).toHaveBeenCalledOnceWith({
        requestId: jasmine.any(String) as unknown as string, partyId: 'p1', locationId: 'l1', mode: 'upi', amount: 100.01, reference: 'UTR9', note: 'Part', billId: null
      });
      expect(notifier.info).toHaveBeenCalledWith('100.01 received from Ramesh.');
      expect(component.collectOpen).toBeFalse();
      expect(khata.getPartyCredit).toHaveBeenCalledTimes(2);
    });

    it('shows the database sentence and retries with the same request id until the payment changes', async () => {
      spyOn(console, 'error');
      khata.collect.and.rejectWith({ code: 'P0001', message: 'The amount is more than the customer owes (250.00).' });
      const component = await opened();
      await component.confirmCollect();
      expect(component.collectError).toBe('The amount is more than the customer owes (250.00).');
      expect(component.collectOpen).toBeTrue();
      await component.confirmCollect();
      const ids = khata.collect.calls.allArgs().map(args => args[0].requestId);
      expect(ids[1]).toBe(ids[0]);
      component.setAmount('200');
      await component.confirmCollect();
      expect(khata.collect.calls.mostRecent().args[0].requestId).not.toBe(ids[0]);
    });

    it('refuses a second save while one is running', async () => {
      let finish!: (id: string) => void;
      khata.collect.and.returnValue(new Promise<string>(resolve => (finish = resolve)));
      const component = await opened();
      const first = component.confirmCollect();
      await component.confirmCollect();
      expect(khata.collect).toHaveBeenCalledTimes(1);
      finish('c2');
      await first;
    });
  });

  it('voids a payment with a reason', async () => {
    const fixture = await render(['khata.collect']);
    const component = fixture.componentInstance;
    component.openVoid(component.credit!.collections[0]);
    await component.confirmVoid();
    expect(khata.voidCollection).not.toHaveBeenCalled();
    expect(component.voidError).toBe('Give a reason.');
    component.voidReason = ' Entered twice ';
    await component.confirmVoid();
    expect(khata.voidCollection).toHaveBeenCalledWith('c1', 'Entered twice');
    expect(component.voiding).toBeNull();
    expect(khata.getPartyCredit).toHaveBeenCalledTimes(2);
  });

  it('shows the database sentence when voiding is refused', async () => {
    spyOn(console, 'error');
    khata.voidCollection.and.rejectWith({ code: 'P0001', message: 'That collection is already void.' });
    const fixture = await render(['khata.collect']);
    const component = fixture.componentInstance;
    component.openVoid(component.credit!.collections[0]);
    component.voidReason = 'x';
    await component.confirmVoid();
    expect(component.voidError).toBe('That collection is already void.');
    expect(component.voiding).not.toBeNull();
  });

  it('saves an opening balance, and shows why it is refused', async () => {
    const fixture = await render(['khata.collect']);
    const component = fixture.componentInstance;
    component.openOpening();
    expect(component.openingAmount).toBe(150);
    expect(component.openingDate).toBe('2026-12-01');
    component.openingAmount = -1;
    await component.confirmOpening();
    expect(component.openingError).toBe('Enter the amount, or 0 for none.');
    spyOn(console, 'error');
    khata.setOpeningBalance.and.rejectWith({ code: 'P0001', message: 'The opening balance cannot be less than the 100.00 already collected against it.' });
    component.openingAmount = 50;
    await component.confirmOpening();
    expect(component.openingError).toBe('The opening balance cannot be less than the 100.00 already collected against it.');
    khata.setOpeningBalance.and.resolveTo();
    component.openingAmount = 200.456;
    component.openingDate = '';
    await component.confirmOpening();
    expect(khata.setOpeningBalance).toHaveBeenCalledWith('p1', 200.46, null);
    expect(component.openingOpen).toBeFalse();
    await flush();
  });
});
