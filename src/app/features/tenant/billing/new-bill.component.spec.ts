import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Notifier } from '../../../core/notifier.service';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { PartiesService, PartyRow } from '../parties/parties.service';
import { BillsService, SellableItem } from './bills.service';
import { NewBillComponent } from './new-bill.component';

describe('NewBillComponent', () => {
  let bills: jasmine.SpyObj<BillsService>;
  let supabase: jasmine.SpyObj<SupabaseService>;
  let parties: jasmine.SpyObj<PartiesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let router: jasmine.SpyObj<Router>;
  let component: NewBillComponent;
  const bolt: SellableItem = {
    variantId: 'v-bolt', productName: 'Bolt', localName: null, variantName: '8 mm', code: 'BT-1', unitSymbol: 'pc',
    unitPrice: 60, listPrice: 60, onSale: false, taxRatePct: 18, available: 10, elsewhere: 0
  };
  const nut: SellableItem = {
    variantId: 'v-nut', productName: 'Nut', localName: null, variantName: '', code: 'NT-1', unitSymbol: 'pc',
    unitPrice: 5, listPrice: 5, onSale: false, taxRatePct: 0, available: 100, elsewhere: 0
  };
  const gone: SellableItem = { ...nut, variantId: 'v-gone', productName: 'Gone', available: 0, elsewhere: 14 };
  const customer: PartyRow = {
    id: 'p1', name: 'Ramesh', phone: '98200', email: '', gstin: '', address: '', city: 'Pune', notes: '',
    isCustomer: true, isContractor: false, isSupplier: false, isActive: true
  };
  const flush = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(async () => {
    localStorage.removeItem('hd.bill-location');
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['searchItems', 'create']);
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    supabase.rpc.and.resolveTo({ data: [{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }], error: null } as any);
    bills.searchItems.and.resolveTo([bolt, nut, gone]);
    bills.create.and.resolveTo('bill-1');
    parties = jasmine.createSpyObj<PartiesService>('PartiesService', ['list']);
    parties.list.and.resolveTo({ rows: [customer], total: 1 });
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    router = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    router.navigateByUrl.and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: BillsService, useValue: bills },
        { provide: SupabaseService, useValue: supabase },
        { provide: PartiesService, useValue: parties },
        { provide: Notifier, useValue: notifier },
        { provide: Router, useValue: router },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } }
      ]
    });
    component = TestBed.runInInjectionContext(() => new NewBillComponent());
    await component.loadLocations();
    await flush();
  });

  it('starts at the first location and lists items there', () => {
    expect(component.locationId).toBe('l1');
    expect(bills.searchItems).toHaveBeenCalledWith('l1', '', 20);
    expect(component.results.length).toBe(3);
  });

  it('remembers the location that was picked and uses it next time', async () => {
    component.changeLocation('l2');
    await flush();
    expect(bills.searchItems).toHaveBeenCalledWith('l2', '', 20);
    const again = TestBed.runInInjectionContext(() => new NewBillComponent());
    await again.loadLocations();
    expect(again.locationId).toBe('l2');
  });

  it('says so when the locations cannot be loaded', async () => {
    spyOn(console, 'error');
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await component.loadLocations();
    expect(component.locationError).toBe('Your locations could not be loaded. Try again.');
    expect(component.loadingLocations).toBeFalse();
  });

  it('adds an item once and raises its quantity when it is added again', () => {
    component.add(bolt);
    component.add(bolt);
    component.add(nut);
    expect(component.lines.map(line => [line.item.variantId, line.quantity])).toEqual([['v-bolt', 2], ['v-nut', 1]]);
    expect(component.term).toBe('');
  });

  it('adds the first item that can be sold when Enter is pressed, skipping one that is out of stock', () => {
    component.results = [gone, nut];
    component.onSearchEnter(new Event('keydown'));
    expect(component.lines.map(line => line.item.variantId)).toEqual(['v-nut']);
    component.results = [gone];
    component.onSearchEnter(new Event('keydown'));
    expect(component.lines.length).toBe(1);
  });

  it('only offers items with a price and stock', () => {
    expect(component.canPick(bolt)).toBeTrue();
    expect(component.canPick(gone)).toBeFalse();
    expect(component.canPick({ ...bolt, unitPrice: 0 })).toBeFalse();
    expect(component.pickHint(gone)).toBe('Out of stock here');
    expect(component.pickHint({ ...bolt, unitPrice: 0 })).toBe('No selling price');
    expect(component.pickHint(bolt)).toBe('10 pc here');
  });

  it('lets an item with no stock be billed when the workspace allows selling below zero, and says it was not counted', () => {
    (TestBed.inject(TenantService) as unknown as { current: () => unknown }).current = () => ({ preferences: { ALLOW_NEGATIVE_STOCK: 'yes' } });
    expect(component.allowNegative).toBeTrue();
    expect(component.canPick(gone)).toBeTrue();
    expect(component.pickHint(gone)).toBe('None counted here');
    component.add(bolt);
    component.setQuantity(component.lines[0], '25');
    expect(component.problems.some(problem => problem.includes('only'))).toBeFalse();
    expect(component.canPick({ ...gone, unitPrice: 0 })).toBeFalse();
  });

  it('keeps refusing more than is in stock while the rule is off', () => {
    expect(component.allowNegative).toBeFalse();
    component.add(bolt);
    component.setQuantity(component.lines[0], '25');
    expect(component.problems.some(problem => problem.includes('only 10 pc here'))).toBeTrue();
  });

  it('adds up the lines, tax and discount the way the database does', () => {
    component.add(bolt);
    component.setQuantity(component.lines[0], '2');
    component.add(nut);
    component.setQuantity(component.lines[1], '10');
    expect(component.totals).toEqual({ subtotal: 170, discountTotal: 0, taxTotal: 21.6, grandTotal: 191.6 });
    component.setDiscount(component.lines[0], '3');
    expect(component.totals.grandTotal).toBe(round(191.6 - 3 - 0.54));
  });

  it('lists what stops a bill, in plain words', () => {
    expect(component.problems).toEqual(['Add at least one item.']);
    component.add(bolt);
    component.setQuantity(component.lines[0], '11');
    expect(component.problems).toContain('Bolt 8 mm: only 10 pc here.');
    component.setQuantity(component.lines[0], '0');
    expect(component.problems).toContain('Bolt 8 mm: enter a quantity above zero, with up to 3 decimals.');
    component.setQuantity(component.lines[0], '1.2345');
    expect(component.problems.some(problem => problem.includes('up to 3 decimals'))).toBeTrue();
    component.setQuantity(component.lines[0], '1');
    component.setDiscount(component.lines[0], '61');
    expect(component.problems).toContain('Bolt 8 mm: the discount cannot be more than the item total.');
    component.setDiscount(component.lines[0], '0');
    expect(component.problems).toEqual(['Choose a customer to leave the balance on credit, or take the full payment.']);
  });

  it('wants a customer for credit, and no more than the total paid', () => {
    component.add(nut);
    component.addPayment('cash', 2);
    expect(component.due).toBe(3);
    expect(component.problems.some(problem => problem.startsWith('Choose a customer'))).toBeTrue();
    component.pickParty(customer);
    expect(component.problems).toEqual([]);
    component.payments[0].amount = 9;
    expect(component.due).toBe(-4);
    expect(component.problems).toContain('The payments are more than the bill total.');
    component.payments[0].amount = null;
    expect(component.problems).toContain('Enter an amount for every payment, or remove it.');
  });

  it('pays the rest in one payment', () => {
    component.add(bolt);
    component.payRest('upi');
    expect(component.payments).toEqual([{ mode: 'upi', amount: 70.8, reference: '' }]);
    expect(component.due).toBe(0);
    component.payRest();
    expect(component.payments.length).toBe(1);
  });

  it('finds customers as the person types and clears the choice', async () => {
    component.onPartySearch('ram');
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(parties.list).toHaveBeenCalledWith({ search: 'ram', kind: 'customer', includeInactive: false, limit: 8, offset: 0 });
    expect(component.partyResults).toEqual([customer]);
    component.pickParty(customer);
    expect(component.party).toBe(customer);
    expect(component.partyResults).toEqual([]);
    component.clearParty();
    expect(component.party).toBeNull();
  });

  it('does not save a bill with problems', async () => {
    await component.save();
    expect(bills.create).not.toHaveBeenCalled();
    expect(component.submitted).toBeTrue();
  });

  it('sends only what was chosen, never a price, then opens the bill', async () => {
    component.add(bolt);
    component.setQuantity(component.lines[0], '2');
    component.setDiscount(component.lines[0], '3.456');
    component.pickParty(customer);
    component.addPayment('upi', 50);
    component.payments[0].reference = ' UTR1 ';
    await component.save();
    const request = bills.create.calls.mostRecent().args[0];
    expect(request).toEqual({
      requestId: jasmine.any(String), locationId: 'l1', partyId: 'p1',
      lines: [{ variantId: 'v-bolt', quantity: 2, discount: 3.46 }],
      payments: [{ mode: 'upi', amount: 50, reference: 'UTR1' }]
    });
    expect(JSON.stringify(request)).not.toContain('unitPrice');
    expect(notifier.info).toHaveBeenCalledWith('The bill was saved.');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/acme/home/bills/bill-1');
    expect(component.lines).toEqual([]);
  });

  it('keeps the bill and shows the database sentence when saving fails', async () => {
    spyOn(console, 'error');
    bills.create.and.rejectWith({ code: 'P0001', message: 'Not enough stock for: Bolt 8 mm (1 pc here).' });
    component.add(bolt);
    component.addPayment('cash', 70.8);
    await component.save();
    expect(component.saveError).toBe('Not enough stock for: Bolt 8 mm (1 pc here).');
    expect(component.lines.length).toBe(1);
    expect(component.saving).toBeFalse();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('retries with the same request id, and uses a new one once the bill is changed', async () => {
    spyOn(console, 'error');
    bills.create.and.rejectWith(new Error('offline'));
    component.add(bolt);
    component.addPayment('cash', 70.8);
    await component.save();
    await component.save();
    const [first, second] = bills.create.calls.allArgs().map(args => args[0].requestId);
    expect(second).toBe(first);
    component.setQuantity(component.lines[0], '2');
    component.payments[0].amount = 141.6;
    await component.save();
    expect(bills.create.calls.mostRecent().args[0].requestId).not.toBe(first);
  });

  it('refuses a second save while one is running', async () => {
    let finish!: (id: string) => void;
    bills.create.and.returnValue(new Promise<string>(resolve => (finish = resolve)));
    component.add(nut);
    component.addPayment('cash', 5);
    const first = component.save();
    await component.save();
    expect(bills.create).toHaveBeenCalledTimes(1);
    finish('bill-2');
    await first;
  });

  it('shows a search error without losing the bill', async () => {
    spyOn(console, 'error');
    component.add(nut);
    bills.searchItems.and.rejectWith({ code: 'P0001', message: 'Choose an active store or warehouse.' });
    await component.runSearch();
    expect(component.searchError).toBe('Choose an active store or warehouse.');
    expect(component.lines.length).toBe(1);
  });

  it('ignores a slow search that finishes after a newer one', async () => {
    let finishSlow!: (items: SellableItem[]) => void;
    bills.searchItems.and.returnValues(new Promise<SellableItem[]>(resolve => (finishSlow = resolve)), Promise.resolve([nut]));
    const slow = component.runSearch();
    await component.runSearch();
    finishSlow([bolt]);
    await slow;
    expect(component.results).toEqual([nut]);
  });

  it('clears the bill', () => {
    component.add(bolt);
    component.pickParty(customer);
    component.addPayment('cash', 10);
    component.clearBill();
    expect(component.lines).toEqual([]);
    expect(component.payments).toEqual([]);
    expect(component.party).toBeNull();
  });
  it('points at stock elsewhere only when the item is out here and in stock somewhere else', () => {
    expect(component.showElsewhere(gone)).toBeTrue();
    expect(component.showElsewhere({ ...gone, elsewhere: 0 })).toBeFalse();
    expect(component.showElsewhere({ ...bolt, elsewhere: 5 })).toBeFalse();
  });
});

const round = (value: number): number => Math.round(value * 100) / 100;
