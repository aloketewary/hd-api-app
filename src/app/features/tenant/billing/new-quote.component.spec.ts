import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Notifier } from '../../../core/notifier.service';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { PartiesService, PartyRow } from '../parties/parties.service';
import { QuotesService } from '../quotes/quotes.service';
import { BillsService, SellableItem } from './bills.service';
import { NewBillComponent } from './new-bill.component';

/** The counter screen when the route says mode: 'quote'. */
describe('NewBillComponent as a quotation', () => {
  let bills: jasmine.SpyObj<BillsService>;
  let supabase: jasmine.SpyObj<SupabaseService>;
  let quotes: jasmine.SpyObj<QuotesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let router: jasmine.SpyObj<Router>;
  let component: NewBillComponent;
  const bolt: SellableItem = {
    variantId: 'v-bolt', productName: 'Bolt', localName: null, variantName: '8 mm', code: 'BT-1', unitSymbol: 'pc',
    unitPrice: 60, listPrice: 60, onSale: false, taxRatePct: 18, available: 10, elsewhere: 0
  };
  const none: SellableItem = { ...bolt, variantId: 'v-none', productName: 'Rare', variantName: '', available: 0 };
  const free: SellableItem = { ...bolt, variantId: 'v-free', productName: 'Free', variantName: '', unitPrice: 0 };
  const customer: PartyRow = {
    id: 'p1', name: 'Ramesh', phone: '98200', email: '', gstin: '', address: '', city: 'Pune', notes: '',
    isCustomer: true, isContractor: false, isSupplier: false, isActive: true
  };
  const flush = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(async () => {
    localStorage.removeItem('hd.bill-location');
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['searchItems', 'create']);
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    supabase.rpc.and.resolveTo({ data: [{ id: 'l1', name: 'Main store', kind: 'store' }], error: null } as any);
    bills.searchItems.and.resolveTo([bolt, none, free]);
    quotes = jasmine.createSpyObj<QuotesService>('QuotesService', ['create']);
    quotes.create.and.resolveTo('quote-1');
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    router = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    router.navigateByUrl.and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: BillsService, useValue: bills },
        { provide: SupabaseService, useValue: supabase },
        { provide: QuotesService, useValue: quotes },
        { provide: PartiesService, useValue: jasmine.createSpyObj<PartiesService>('PartiesService', ['list']) },
        { provide: Notifier, useValue: notifier },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { data: { mode: 'quote' } } } },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } }
      ]
    });
    component = TestBed.runInInjectionContext(() => new NewBillComponent());
    await component.loadLocations();
    await flush();
  });

  it('knows it is making a quotation', () => {
    expect(component.isQuote).toBeTrue();
  });

  it('lets an item with no stock be quoted, but not one with no price', () => {
    expect(component.canPick(none)).toBeTrue();
    expect(component.canPick(free)).toBeFalse();
    expect(component.pickHint(none)).toBe('None here now');
    expect(component.pickHint(bolt)).toBe('10 pc here');
    expect(component.pickHint(free)).toBe('No selling price');
  });

  it('does not stop a quantity above what is in stock', () => {
    component.add(bolt);
    component.setQuantity(component.lines[0], '50');
    component.pickParty(customer);
    expect(component.problems).toEqual([]);
  });

  it('needs a customer, and ignores payments', () => {
    component.add(bolt);
    expect(component.problems).toEqual(['Choose the customer for this quotation.']);
    component.pickParty(customer);
    component.addPayment('cash', null);
    expect(component.problems).toEqual([]);
  });

  it('still refuses a bad quantity or discount, and a long note', () => {
    component.pickParty(customer);
    component.add(bolt);
    component.setQuantity(component.lines[0], '0');
    expect(component.problems.some(problem => problem.includes('quantity above zero'))).toBeTrue();
    component.setQuantity(component.lines[0], '1');
    component.setDiscount(component.lines[0], '61');
    expect(component.problems).toContain('Bolt 8 mm: the discount cannot be more than the item total.');
    component.setDiscount(component.lines[0], '0');
    component.note = 'x'.repeat(301);
    expect(component.problems).toEqual(['The note can have 300 characters at most.']);
  });

  it('saves a quotation with its validity and note, then opens it', async () => {
    component.add(bolt);
    component.setQuantity(component.lines[0], '2');
    component.setDiscount(component.lines[0], '3');
    component.pickParty(customer);
    component.validDays = 15;
    component.note = ' Delivery on Friday ';
    await component.save();
    expect(quotes.create).toHaveBeenCalledTimes(1);
    expect(quotes.create.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({
      locationId: 'l1', partyId: 'p1', lines: [{ variantId: 'v-bolt', quantity: 2, discount: 3 }], validDays: 15, note: 'Delivery on Friday'
    }));
    expect(quotes.create.calls.mostRecent().args[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(bills.create).not.toHaveBeenCalled();
    expect(notifier.info).toHaveBeenCalledWith('The quotation was saved.');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/acme/home/quotes/quote-1');
    expect(component.lines).toEqual([]);
    expect(component.validDays).toBe(7);
    expect(component.note).toBe('');
  });

  it('does not save without a customer', async () => {
    component.add(bolt);
    await component.save();
    expect(quotes.create).not.toHaveBeenCalled();
    expect(component.submitted).toBeTrue();
  });

  it('keeps the quotation and shows the database sentence when saving fails, and retries with the same request id', async () => {
    spyOn(console, 'error');
    quotes.create.and.rejectWith({ code: 'P0001', message: 'The discount on Bolt is above your limit of 5.00 percent.' });
    component.add(bolt);
    component.pickParty(customer);
    await component.save();
    expect(component.saveError).toBe('The discount on Bolt is above your limit of 5.00 percent.');
    expect(component.lines.length).toBe(1);
    await component.save();
    const ids = quotes.create.calls.allArgs().map(args => args[0].requestId);
    expect(ids[1]).toBe(ids[0]);
    component.validDays = 30;
    await component.save();
    expect(quotes.create.calls.mostRecent().args[0].requestId).not.toBe(ids[0]);
  });

  it('uses the quotation wording when the save fails for an unknown reason', async () => {
    spyOn(console, 'error');
    quotes.create.and.rejectWith(new Error('offline'));
    component.add(bolt);
    component.pickParty(customer);
    await component.save();
    expect(component.saveError).toBe('The quotation could not be saved. Try again.');
  });
});
