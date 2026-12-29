import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { BillDetail, BillsService } from '../billing/bills.service';
import { ReturnComponent } from './return.component';
import { ReturnsService } from './returns.service';
describe('ReturnComponent', () => {
  let bills: jasmine.SpyObj<BillsService>;
  let returns: jasmine.SpyObj<ReturnsService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let router: jasmine.SpyObj<Router>;
  const item = (over: Partial<BillDetail['items'][number]> = {}) => ({
    lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 3, unitPrice: 60, lineGross: 180, lineDiscount: 18,
    taxRatePct: 18, lineTax: 29.16, lineTotal: 191.16, returnedQuantity: 0, returnedNet: 0, returnedTax: 0, ...over
  });
  const bill = (over: Partial<BillDetail> = {}): BillDetail => ({
    id: 'b1', number: 'MS/2026-27/00001', status: 'final', createdAt: '2027-01-02T09:00:00Z', voidedAt: null, voidReason: null,
    workspace: { name: 'Acme', gstin: '' }, location: { id: 'l1', name: 'Main store', address: '', city: '' },
    party: { id: 'p1', name: 'Ramesh', phone: '', gstin: '', address: '', city: '' },
    subtotal: 180, discountTotal: 18, taxTotal: 29.16, grandTotal: 191.16, paidTotal: 100, balance: 91.16, returnedTotal: 0, refundedTotal: 0, returns: [],
    items: [item(), item({ lineNo: 2, productName: 'Nut', variantName: '', quantity: 3, lineGross: 15, lineDiscount: 1, lineTax: 0, lineTotal: 14, taxRatePct: 0 })],
    payments: [], collections: [], ...over
  });
  async function create(over: Partial<BillDetail> = {}) {
    bills.get.and.resolveTo(bill(over));
    TestBed.configureTestingModule({
      providers: [
        { provide: BillsService, useValue: bills },
        { provide: ReturnsService, useValue: returns },
        { provide: Notifier, useValue: notifier },
        { provide: Router, useValue: router },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'b1' } } } }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new ReturnComponent());
    await component.load();
    return component;
  }
  beforeEach(() => {
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['get']);
    returns = jasmine.createSpyObj<ReturnsService>('ReturnsService', ['create']);
    returns.create.and.resolveTo('n1');
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    router = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    router.navigateByUrl.and.resolveTo(true);
  });
  it('lists every line with what can still be returned', async () => {
    const component = await create({ items: [item({ returnedQuantity: 1, returnedNet: 54, returnedTax: 9.72 }), item({ lineNo: 2, returnedQuantity: 3 })] });
    expect(component.rows.map(row => row.left)).toEqual([2, 0]);
    expect(component.open).toBeTrue();
  });
  it('is closed for a void bill and for a bill with nothing left', async () => {
    expect((await create({ status: 'voided' })).open).toBeFalse();
    TestBed.resetTestingModule();
    expect((await create({ items: [item({ returnedQuantity: 3 })] })).open).toBeFalse();
  });
  it('previews the value, what it cancels and what is paid back', async () => {
    const component = await create();
    component.rows[0].qty = '1';
    expect(component.value).toBe(63.72);
    expect(component.split).toEqual({ applied: 63.72, refund: 0 });
    component.fillAll();
    expect(component.value).toBe(191.16 + 14);
    expect(component.split).toEqual({ applied: 91.16, refund: 114 });
    component.clear();
    expect(component.value).toBe(0);
  });
  it('flags a quantity that is too large, negative, or not a number, and leaves it out of the total', async () => {
    const component = await create();
    component.rows[0].qty = '4';
    expect(component.rowError(component.rows[0])).toBe('Only 3 pc can be returned.');
    component.rows[0].qty = 'abc';
    expect(component.rowError(component.rows[0])).toBe('Enter a number.');
    component.rows[0].qty = '-1';
    expect(component.rowError(component.rows[0])).toBe('Enter a number.');
    component.rows[0].qty = '1.2345';
    expect(component.rowError(component.rows[0])).toBe('Use up to 3 decimals.');
    expect(component.value).toBe(0);
    expect(component.hasRowError).toBeTrue();
  });
  it('needs a quantity and a reason before it saves', async () => {
    const component = await create();
    await component.save();
    expect(component.saveError).toBe('Enter the quantity to return for at least one item.');
    component.rows[0].qty = '1';
    await component.save();
    expect(component.reasonError).toBe('Give a reason.');
    expect(returns.create).not.toHaveBeenCalled();
  });
  it('sends the chosen lines, the restock choice and the refund mode only when money goes back, then opens the credit note', async () => {
    const component = await create({ balance: 0 });
    component.rows[0].qty = '1';
    component.rows[1].qty = '2';
    component.rows[1].restock = false;
    component.reason = ' Wrong size ';
    component.refundMode = 'upi';
    await component.save();
    const request = returns.create.calls.mostRecent().args[0];
    expect(request.billId).toBe('b1');
    expect(request.reason).toBe('Wrong size');
    expect(request.refundMode).toBe('upi');
    expect(request.lines).toEqual([{ lineNo: 1, quantity: 1, restock: true }, { lineNo: 2, quantity: 2, restock: false }]);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/acme/home/returns/n1');
  });
  it('sends no refund mode when the return only cancels credit', async () => {
    const component = await create({ balance: 191.16 });
    component.rows[0].qty = '1';
    component.reason = 'x';
    await component.save();
    expect(returns.create.calls.mostRecent().args[0].refundMode).toBeNull();
  });
  it('keeps the request id when asking again with the same return, and uses a new one when it changes', async () => {
    spyOn(console, 'error');
    returns.create.and.rejectWith(new Error('offline'));
    const component = await create();
    component.rows[0].qty = '1';
    component.reason = 'x';
    await component.save();
    await component.save();
    const [first, second] = returns.create.calls.allArgs().map(args => args[0].requestId);
    expect(first).toBe(second);
    component.rows[0].qty = '2';
    await component.save();
    expect(returns.create.calls.mostRecent().args[0].requestId).not.toBe(first);
    expect(component.saveError).toBe('The return could not be saved. Try again.');
  });
  it('shows the database sentence when the return is refused', async () => {
    spyOn(console, 'error');
    returns.create.and.rejectWith({ code: 'P0001', message: 'Only 0 of Bolt 8 mm pc can still be returned.' });
    const component = await create();
    component.rows[0].qty = '1';
    component.reason = 'x';
    await component.save();
    expect(component.saveError).toBe('Only 0 of Bolt 8 mm pc can still be returned.');
    expect(component.saving).toBeFalse();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
