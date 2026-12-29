import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { CreditNoteComponent } from './credit-note.component';
import { CreditNoteDetail, ReturnsService } from './returns.service';
const PREFS: Record<string, string> = { BUSINESS_ADDRESS: 'Shop 4, Market Road\nPune', BUSINESS_PHONE: '98200 11111', BILL_FOOTER: 'Visit again', BILL_TERMS: 'No returns after 7 days.' };
describe('CreditNoteComponent', () => {
  let returns: jasmine.SpyObj<ReturnsService>;
  const note: CreditNoteDetail = {
    id: 'n1', number: 'CMS/2026-27/00001', createdAt: '2027-01-02T09:00:00Z', createdBy: 'Manager A', reason: 'Wrong size',
    workspace: { name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' }, bill: { id: 'b1', number: 'MS/2026-27/00001', createdAt: '2027-01-01T09:00:00Z' },
    location: { id: 'l1', name: 'Main store', address: 'Shop 4', city: 'Pune' },
    party: { id: 'p1', name: 'Ramesh', phone: '98200', gstin: '', address: '', city: 'Pune' },
    subtotal: 54, taxTotal: 9.72, grandTotal: 63.72, appliedAmount: 13.72, refundAmount: 50, refundMode: 'upi',
    items: [{ lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 1, taxRatePct: 18, lineNet: 54, lineTax: 9.72, lineTotal: 63.72, restock: false }]
  };
  async function render(found: CreditNoteDetail | null = note) {
    returns.get.and.resolveTo(found);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ReturnsService, useValue: returns },
        { provide: TenantService, useValue: { current: () => ({ preferences: PREFS }), link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'n1' } } } }
      ]
    });
    const fixture = TestBed.createComponent(CreditNoteComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    // The component changes plain fields after an await, as a browser tick would refresh it; here the view is marked by hand.
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    return fixture;
  }
  beforeEach(() => {
    returns = jasmine.createSpyObj<ReturnsService>('ReturnsService', ['get']);
  });
  it('shows the credit note: number, bill, customer, items, and where the money went', async () => {
    const text = (await render()).nativeElement.textContent as string;
    expect(returns.get).toHaveBeenCalledWith('n1');
    expect(text).toContain('CMS/2026-27/00001');
    expect(text).toContain('Acme Hardware');
    expect(text).toContain('GSTIN 27AAAAA0000A1Z5');
    expect(text).toContain('Against bill MS/2026-27/00001');
    expect(text).toContain('Main store, Shop 4, Pune');
    expect(text).toContain('Ramesh');
    expect(text).toContain('Reason: Wrong size');
    expect(text).toContain('Bolt 8 mm');
    expect(text).toContain('63.72');
    expect(text).toContain('Cancelled what the customer owed');
    expect(text).toContain('13.72');
    expect(text).toContain('Paid back (UPI)');
    expect(text).toContain('Not put back in stock');
  });
  it('says so when the credit note is not there', async () => {
    expect(((await render(null)).nativeElement.textContent as string)).toContain('This credit note was not found');
  });
  it('shows an error with a way to try again', async () => {
    spyOn(console, 'error');
    returns.get.and.rejectWith(new Error('offline'));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ReturnsService, useValue: returns },
        { provide: TenantService, useValue: { current: () => ({ preferences: PREFS }), link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'n1' } } } }
      ]
    });
    const fixture = TestBed.createComponent(CreditNoteComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    // The component changes plain fields after an await, as a browser tick would refresh it; here the view is marked by hand.
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(fixture.componentInstance.loadError).toBe('The credit note could not be loaded. Try again.');
    expect(fixture.nativeElement.textContent).toContain('Try again');
  });
});
