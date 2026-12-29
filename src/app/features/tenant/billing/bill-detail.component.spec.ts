import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { resolveFormats } from './bill-formats';
import { BillFormatsService } from './bill-formats.service';
import { BillDetail, BillsService } from './bills.service';
import { BillDetailComponent } from './bill-detail.component';

const PREFS: Record<string, string> = { BUSINESS_ADDRESS: 'Shop 4, Market Road\nPune', BUSINESS_PHONE: '98200 11111', BILL_FOOTER: 'Visit again', BILL_TERMS: 'No returns after 7 days.' };
describe('BillDetailComponent', () => {
  let bills: jasmine.SpyObj<BillsService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let formats: jasmine.SpyObj<BillFormatsService>;
  const bill: BillDetail = {
    id: 'b1', number: 'MS/2026-27/00001', status: 'final', createdAt: '2027-01-02T09:00:00Z', voidedAt: null, voidReason: null,
    workspace: { name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' },
    location: { id: 'l1', name: 'Main store', address: 'Shop 4', city: 'Pune' },
    party: { id: 'p1', name: 'Ramesh', phone: '98200', gstin: '27AAPFU0939F1ZV', address: '', city: 'Pune' },
    subtotal: 120, discountTotal: 0, taxTotal: 21.6, grandTotal: 141.6, paidTotal: 100, balance: 41.6,
    returnedTotal: 0, refundedTotal: 0, returns: [],
    items: [{ lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 2, unitPrice: 60, lineGross: 120, lineDiscount: 0, taxRatePct: 18, lineTax: 21.6, lineTotal: 141.6, returnedQuantity: 0, returnedNet: 0, returnedTax: 0 }],
    payments: [{ mode: 'upi', amount: 100, reference: 'UTR1' }],
    collections: [{ collectionId: 'c1', at: '2027-01-05T09:00:00Z', mode: 'cash', amount: 25, reference: '' }]
  };

  function create(permissions: string[], id = 'b1') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BillsService, useValue: bills },
        { provide: BillFormatsService, useValue: formats },
        { provide: Notifier, useValue: notifier },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: TenantService, useValue: { current: () => ({ preferences: PREFS }), link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => id } } } }
      ]
    });
    return TestBed.createComponent(BillDetailComponent);
  }
  async function render(permissions: string[]) {
    const fixture = create(permissions);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve));
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['get', 'void']);
    bills.get.and.resolveTo(bill);
    bills.void.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    formats = jasmine.createSpyObj<BillFormatsService>('BillFormatsService', ['forLocation']);
    formats.forLocation.and.resolveTo(resolveFormats(['a4-classic', 'thermal-80'], 'a4-classic'));
    localStorage.removeItem('hd.billFormat.l1');
  });

  it('shows the bill: number, customer, items, totals, payments and credit', async () => {
    const fixture = await render([]);
    const text = fixture.nativeElement.textContent as string;
    expect(bills.get).toHaveBeenCalledWith('b1');
    expect(text).toContain('MS/2026-27/00001');
    expect(text).toContain('Main store, Shop 4, Pune');
    expect(text).toContain('Acme Hardware');
    expect(text).toContain('GSTIN 27AAAAA0000A1Z5');
    expect(text).toContain('Ramesh');
    expect(text).toContain('GSTIN 27AAPFU0939F1ZV');
    expect(text).toContain('Bolt 8 mm');
    expect(text).toContain('UPI (UTR1)');
    expect(text).toContain('Balance on credit');
    expect(text).toMatch(/Collected .* \(Cash\)/);
    expect(text).toContain('25.00');
    expect(text).toContain('141.60');
  });

  it('prints the business contact details, the terms and the footer from Settings', async () => {
    const fixture = await render([]);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Shop 4, Market Road');
    expect(text).toContain('98200 11111');
    expect(text).toContain('No returns after 7 days.');
    expect(text).toContain('Visit again');
    expect(text).not.toContain('Thank you.');
  });
  it('offers Void only to people who may void a final bill', async () => {
    bills.get.and.resolveTo({ ...bill, collections: [] });
    expect((await render([])).nativeElement.textContent).not.toContain('Void bill');
    TestBed.resetTestingModule();
    expect((await render(['bills.void'])).nativeElement.textContent).toContain('Void bill');
    TestBed.resetTestingModule();
    bills.get.and.resolveTo({ ...bill, status: 'voided', voidReason: 'Mistake', voidedAt: '2027-01-02T10:00:00Z' });
    const text = (await render(['bills.void'])).nativeElement.textContent as string;
    expect(text).not.toContain('Void bill');
    expect(text).toContain('Void.');
    expect(text).toContain('Mistake');
  });

  it('does not offer Void while money collected against the bill stands, and says why', async () => {
    const text = (await render(['bills.void'])).nativeElement.textContent as string;
    expect(text).not.toContain('Void bill');
    expect(text).toContain('Void those payments on the customer');
    TestBed.resetTestingModule();
    bills.get.and.resolveTo({ ...bill, collections: [] });
    expect((await render(['bills.void'])).nativeElement.textContent).toContain('Void bill');
  });

  it('says so when the bill is not there', async () => {
    bills.get.and.resolveTo(null);
    const fixture = await render([]);
    expect(fixture.nativeElement.textContent).toContain('This bill was not found');
  });

  it('shows an error with a way to try again', async () => {
    spyOn(console, 'error');
    bills.get.and.rejectWith(new Error('offline'));
    const fixture = await render([]);
    expect(fixture.componentInstance.loadError).toBe('The bill could not be loaded. Try again.');
    expect(fixture.nativeElement.textContent).toContain('Try again');
  });

  it('needs a reason to void, then voids and reloads', async () => {
    bills.get.and.resolveTo({ ...bill, collections: [] });
    const fixture = await render(['bills.void']);
    const component = fixture.componentInstance;
    component.openVoid();
    await component.confirmVoid();
    expect(bills.void).not.toHaveBeenCalled();
    expect(component.voidError).toBe('Give a reason.');
    component.voidReason = '  Wrong customer ';
    await component.confirmVoid();
    expect(bills.void).toHaveBeenCalledWith('b1', 'Wrong customer');
    expect(notifier.info).toHaveBeenCalledWith('MS/2026-27/00001 was voided and its stock returned.');
    expect(component.voidOpen).toBeFalse();
    expect(bills.get).toHaveBeenCalledTimes(2);
  });

  it('shows the database sentence when voiding fails and keeps the dialog open', async () => {
    spyOn(console, 'error');
    bills.get.and.resolveTo({ ...bill, collections: [] });
    bills.void.and.rejectWith({ code: 'P0001', message: 'That bill is already void.' });
    const fixture = await render(['bills.void']);
    const component = fixture.componentInstance;
    component.openVoid();
    component.voidReason = 'x';
    await component.confirmVoid();
    expect(component.voidError).toBe('That bill is already void.');
    expect(component.voidOpen).toBeTrue();
    expect(component.voiding).toBeFalse();
  });

  it('prints with the paper of the chosen format and cleans up afterwards', async () => {
    const fixture = await render([]);
    const component = fixture.componentInstance;
    const printSpy = spyOn(window, 'print');
    expect(component.selected.id).toBe('a4-classic');
    component.choose('thermal-80');
    component.print();
    expect(document.body.classList).toContain('print-bill');
    expect(document.body.classList).toContain('print-layout-receipt');
    expect(Array.from(document.head.querySelectorAll('style')).some(style => style.textContent?.includes('80mm auto'))).toBeTrue();
    expect(printSpy).toHaveBeenCalled();
    window.dispatchEvent(new Event('afterprint'));
    expect(document.body.classList).not.toContain('print-bill');
    expect(document.body.classList).not.toContain('print-layout-receipt');
    expect(Array.from(document.head.querySelectorAll('style')).some(style => style.textContent?.includes('80mm auto'))).toBeFalse();
  });
  it('shows the bill in the default format of its location, and in another format when one is chosen', async () => {
    formats.forLocation.and.resolveTo(resolveFormats(['thermal-58', 'a4-classic'], 'thermal-58'));
    const fixture = await render([]);
    expect(formats.forLocation).toHaveBeenCalledWith('l1');
    const sheet = () => fixture.nativeElement.querySelector('.bill-sheet') as HTMLElement;
    expect(sheet().dataset['format']).toBe('thermal-58');
    expect(sheet().classList).toContain('fmt-receipt');
    fixture.componentInstance.choose('a4-classic');
    fixture.componentRef.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(sheet().dataset['format']).toBe('a4-classic');
    expect(sheet().classList).toContain('fmt-invoice');
  });
  it('remembers the format chosen at a location on this device', async () => {
    const first = await render([]);
    first.componentInstance.choose('thermal-80');
    expect(localStorage.getItem('hd.billFormat.l1')).toBe('thermal-80');
    TestBed.resetTestingModule();
    const second = await render([]);
    expect(second.componentInstance.selected.id).toBe('thermal-80');
  });
  it('offers a format switch only when the location has more than one, and just Print otherwise', async () => {
    formats.forLocation.and.resolveTo(resolveFormats(['dot-matrix-full'], 'dot-matrix-full'));
    const fixture = await render([]);
    expect(fixture.nativeElement.querySelector('#bdFormat')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Print Dot matrix, full page');
    expect(fixture.nativeElement.querySelector('.bill-sheet')?.classList).toContain('fmt-text');
  });
  it('still shows and prints the A4 invoice when the formats cannot be read', async () => {
    spyOn(console, 'error');
    formats.forLocation.and.rejectWith(new Error('offline'));
    const fixture = await render([]);
    expect(fixture.componentInstance.selected.id).toBe('a4-classic');
    expect(fixture.nativeElement.querySelector('.bill-sheet')).not.toBeNull();
  });
  it('offers Return items to people who may void, while something is left to return', async () => {
    bills.get.and.resolveTo({ ...bill, collections: [] });
    expect((await render(['bills.void'])).nativeElement.textContent).toContain('Return items');
    TestBed.resetTestingModule();
    expect((await render(['bills.view'])).nativeElement.textContent).not.toContain('Return items');
    TestBed.resetTestingModule();
    bills.get.and.resolveTo({ ...bill, collections: [], items: [{ ...bill.items[0], returnedQuantity: 2 }] });
    expect((await render(['bills.void'])).nativeElement.textContent).not.toContain('Return items');
  });
  it('shows what was returned and paid back, links the credit notes, and does not offer Void after a return', async () => {
    bills.get.and.resolveTo({
      ...bill, collections: [], returnedTotal: 70.8, refundedTotal: 30,
      returns: [{ id: 'n1', number: 'CMS/2026-27/00001', createdAt: '2027-01-03T09:00:00Z', grandTotal: 70.8, refund: 30 }],
      items: [{ ...bill.items[0], returnedQuantity: 1 }]
    });
    const fixture = await render(['bills.void']);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Returned');
    expect(text).toContain('-70.80');
    expect(text).toContain('Paid back');
    expect(text).not.toContain('Void bill');
    expect(text).toContain('Items were returned from this bill, so it cannot be voided.');
    expect(fixture.nativeElement.querySelector('a.bd-note')?.getAttribute('href')).toBe('/acme/home/returns/n1');
  });
});
