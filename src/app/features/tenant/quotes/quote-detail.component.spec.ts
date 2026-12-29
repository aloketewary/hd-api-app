import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { QuoteDetail, QuotesService } from './quotes.service';
import { QuoteDetailComponent } from './quote-detail.component';

const PREFS: Record<string, string> = { BUSINESS_ADDRESS: 'Shop 4, Market Road\nPune', BUSINESS_PHONE: '98200 11111', BILL_FOOTER: 'Visit again', BILL_TERMS: 'No returns after 7 days.' };
describe('QuoteDetailComponent', () => {
  let quotes: jasmine.SpyObj<QuotesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let router: jasmine.SpyObj<Router>;
  const quote = (over: Partial<QuoteDetail> = {}): QuoteDetail => ({
    id: 'q1', number: 'QMS/2026-27/00001', status: 'pending', createdAt: '2027-01-02T09:00:00Z', createdBy: 'Sales A', madeByYou: false,
    validUntil: '2027-01-09', note: 'Delivery on Friday', approvedAt: null, approvedBy: null, closedAt: null, closedBy: null, closingReason: null, bill: null,
    workspace: { name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' },
    location: { id: 'l1', name: 'Main store', address: 'Shop 4', city: 'Pune' },
    party: { id: 'p1', name: 'Ramesh', phone: '98200', gstin: '27AAPFU0939F1ZV', address: '', city: 'Pune' },
    subtotal: 120, discountTotal: 3, taxTotal: 21.06, grandTotal: 138.06,
    items: [{ lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 2, unitPrice: 60, lineGross: 120, lineDiscount: 3, taxRatePct: 18, lineTax: 21.06, lineTotal: 138.06 }],
    referral: null,
    ...over
  });

  function create(permissions: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: QuotesService, useValue: quotes },
        { provide: Notifier, useValue: notifier },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: TenantService, useValue: { current: () => ({ preferences: PREFS }), link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'q1' } } } }
      ]
    });
    router = TestBed.inject(Router) as jasmine.SpyObj<Router>;
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    return TestBed.createComponent(QuoteDetailComponent);
  }
  async function render(permissions: string[]) {
    const fixture = create(permissions);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  const buttons = (fixture: { nativeElement: HTMLElement }) =>
    Array.from(fixture.nativeElement.querySelectorAll('.bd-actions button')).map(button => button.textContent?.trim());

  beforeEach(() => {
    quotes = jasmine.createSpyObj<QuotesService>('QuotesService', ['get', 'approve', 'reject', 'cancel', 'billFromQuote']);
    quotes.get.and.resolveTo(quote());
    quotes.approve.and.resolveTo();
    quotes.reject.and.resolveTo();
    quotes.cancel.and.resolveTo();
    quotes.billFromQuote.and.resolveTo('bill-1');
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });

  it('shows the quotation: number, customer, items, totals, validity and note', async () => {
    const fixture = await render([]);
    const text = fixture.nativeElement.textContent as string;
    expect(quotes.get).toHaveBeenCalledWith('q1');
    expect(text).toContain('QMS/2026-27/00001');
    expect(text).toContain('Sales A');
    expect(text).toContain('Prepared for');
    expect(text).toContain('Ramesh');
    expect(text).toContain('Bolt 8 mm');
    expect(text).toContain('138.06');
    expect(text).toContain('Delivery on Friday');
    expect(text).toContain('Valid until 2027-01-09');
    expect(text).toContain('Waiting for approval.');
  });

  it('offers an approver Approve and Reject on a waiting quotation, and nothing else to a person with no rights', async () => {
    expect(buttons(await render(['quotes.approve']))).toEqual(['Approve', 'Reject', 'Print', 'Cancel quotation']);
    TestBed.resetTestingModule();
    expect(buttons(await render([]))).toEqual(['Print']);
  });

  it('lets the person who made it cancel it, but not approve it', async () => {
    quotes.get.and.resolveTo(quote({ madeByYou: true }));
    expect(buttons(await render(['quotes.create']))).toEqual(['Print', 'Cancel quotation']);
  });

  it('offers Make a bill on an approved quotation to billing only', async () => {
    quotes.get.and.resolveTo(quote({ status: 'approved', approvedBy: 'Manager A' }));
    const billing = await render(['bills.create']);
    expect(buttons(billing)).toEqual(['Make a bill', 'Print']);
    expect(billing.nativeElement.textContent).toContain('Manager A approved it.');
    TestBed.resetTestingModule();
    expect(buttons(await render(['quotes.approve']))).toEqual(['Print', 'Cancel quotation']);
  });

  it('shows what happened to a closed quotation and offers no actions', async () => {
    quotes.get.and.resolveTo(quote({ status: 'rejected', closingReason: 'Too much stock needed', closedBy: 'Manager A' }));
    const fixture = await render(['quotes.approve', 'bills.create']);
    expect(buttons(fixture)).toEqual(['Print']);
    expect(fixture.nativeElement.textContent).toContain('Too much stock needed (Manager A)');
    TestBed.resetTestingModule();
    quotes.get.and.resolveTo(quote({ status: 'expired' }));
    expect((await render(['quotes.approve', 'bills.create'])).nativeElement.textContent).toContain('Make a new quotation');
  });

  it('links a billed quotation to its bill', async () => {
    quotes.get.and.resolveTo(quote({ status: 'billed', bill: { id: 'b1', number: 'MS/2026-27/00007' } }));
    const fixture = await render([]);
    const link = fixture.nativeElement.querySelector('.bd-info a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/acme/home/bills/b1');
    expect(link.textContent).toContain('MS/2026-27/00007');
  });

  it('says so when the quotation is not there, and when it cannot be loaded', async () => {
    quotes.get.and.resolveTo(null);
    expect((await render([])).nativeElement.textContent).toContain('This quotation was not found');
    TestBed.resetTestingModule();
    spyOn(console, 'error');
    quotes.get.and.rejectWith(new Error('offline'));
    const fixture = await render([]);
    expect(fixture.componentInstance.loadError).toBe('The quotation could not be loaded. Try again.');
  });

  it('approves and reloads', async () => {
    const fixture = await render(['quotes.approve']);
    await fixture.componentInstance.approve();
    expect(quotes.approve).toHaveBeenCalledWith('q1');
    expect(notifier.info).toHaveBeenCalledWith('QMS/2026-27/00001 was approved.');
    expect(quotes.get).toHaveBeenCalledTimes(2);
  });

  it('shows the database sentence when approving is refused', async () => {
    spyOn(console, 'error');
    quotes.approve.and.rejectWith({ code: 'P0001', message: 'This quotation has expired. Make a new one.' });
    const fixture = await render(['quotes.approve']);
    await fixture.componentInstance.approve();
    expect(fixture.componentInstance.actionError).toBe('This quotation has expired. Make a new one.');
    expect(fixture.componentInstance.working).toBeFalse();
  });

  it('needs a reason to reject or cancel', async () => {
    const fixture = await render(['quotes.approve']);
    const component = fixture.componentInstance;
    component.openClosing('reject');
    await component.confirmClosing();
    expect(quotes.reject).not.toHaveBeenCalled();
    expect(component.actionError).toBe('Give a reason.');
    component.closingReason = '  Too high ';
    await component.confirmClosing();
    expect(quotes.reject).toHaveBeenCalledWith('q1', 'Too high');
    expect(notifier.info).toHaveBeenCalledWith('QMS/2026-27/00001 was rejected.');
    expect(component.closing).toBeNull();
    component.openClosing('cancel');
    component.closingReason = 'Withdrawn';
    await component.confirmClosing();
    expect(quotes.cancel).toHaveBeenCalledWith('q1', 'Withdrawn');
  });

  describe('making a bill', () => {
    async function approved() {
      quotes.get.and.resolveTo(quote({ status: 'approved' }));
      const fixture = await render(['bills.create']);
      fixture.componentInstance.openBill();
      return fixture.componentInstance;
    }

    it('adds up the payments and what goes on credit', async () => {
      const component = await approved();
      expect(component.due).toBe(138.06);
      component.addPayment('cash', 100);
      expect(component.paid).toBe(100);
      expect(component.due).toBe(38.06);
      component.payRest();
      expect(component.due).toBe(0);
      expect(component.billProblems).toEqual([]);
    });

    it('refuses too much paid and a payment without an amount', async () => {
      const component = await approved();
      component.addPayment('cash', 200);
      expect(component.billProblems).toEqual(['The payments are more than the bill total.']);
      component.payments[0].amount = null;
      expect(component.billProblems).toContain('Enter an amount for every payment, or remove it.');
      await component.confirmBill();
      expect(quotes.billFromQuote).not.toHaveBeenCalled();
    });

    it('bills the quotation and opens the bill', async () => {
      const component = await approved();
      component.addPayment('upi', 138.06);
      component.payments[0].reference = ' UTR1 ';
      await component.confirmBill();
      expect(quotes.billFromQuote).toHaveBeenCalledWith(jasmine.any(String), 'q1', [{ mode: 'upi', amount: 138.06, reference: 'UTR1' }]);
      expect(router.navigateByUrl).toHaveBeenCalledWith('/acme/home/bills/bill-1');
      expect(component.billOpen).toBeFalse();
    });

    it('can bill with no payment at all, all on credit', async () => {
      const component = await approved();
      await component.confirmBill();
      expect(quotes.billFromQuote).toHaveBeenCalledWith(jasmine.any(String), 'q1', []);
    });

    it('keeps the dialog open with the database sentence, and retries with the same request id until the payments change', async () => {
      spyOn(console, 'error');
      quotes.billFromQuote.and.rejectWith({ code: 'P0001', message: 'Not enough stock for: Bolt 8 mm (1 pc here).' });
      const component = await approved();
      component.addPayment('cash', 50);
      await component.confirmBill();
      expect(component.billError).toBe('Not enough stock for: Bolt 8 mm (1 pc here).');
      expect(component.billOpen).toBeTrue();
      await component.confirmBill();
      const ids = quotes.billFromQuote.calls.allArgs().map(args => args[0]);
      expect(ids[1]).toBe(ids[0]);
      component.payments[0].amount = 60;
      await component.confirmBill();
      expect(quotes.billFromQuote.calls.mostRecent().args[0]).not.toBe(ids[0]);
    });

    it('refuses a second save while one is running', async () => {
      let finish!: (id: string) => void;
      quotes.billFromQuote.and.returnValue(new Promise<string>(resolve => (finish = resolve)));
      const component = await approved();
      const first = component.confirmBill();
      await component.confirmBill();
      expect(quotes.billFromQuote).toHaveBeenCalledTimes(1);
      finish('bill-2');
      await first;
    });
  });
  it('shows the private referral panel only when the database sent a referral side', async () => {
    quotes.get.and.resolveTo(quote());
    expect((await render(['quotes.approve'])).nativeElement.querySelector('app-quote-referral')).toBeNull();
    TestBed.resetTestingModule();
    quotes.get.and.resolveTo(quote({ status: 'approved', referral: { referrer: { id: 'r1', name: 'Raju', phone: '' }, markupTotal: 40, lines: [{ lineNo: 1, quantity: 2, baseUnitPrice: 60, markupUnit: 20 }] } }));
    const text = (await render(['referrals.view'])).nativeElement.textContent as string;
    expect(text).toContain('Referral fee (private)');
    expect(text).toContain('Raju is owed');
    expect(text).toContain('40.00');
  });
});
