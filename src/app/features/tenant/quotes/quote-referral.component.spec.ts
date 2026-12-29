import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../core/notifier.service';
import { PartiesService } from '../parties/parties.service';
import { QuoteReferralComponent } from './quote-referral.component';
import { QuoteDetail, QuotesService } from './quotes.service';
describe('QuoteReferralComponent', () => {
  let quotes: jasmine.SpyObj<QuotesService>;
  let parties: jasmine.SpyObj<PartiesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  const quote = (referral: QuoteDetail['referral'] = { referrer: null, markupTotal: 0, lines: [{ lineNo: 1, quantity: 2, baseUnitPrice: 60, markupUnit: 0 }, { lineNo: 2, quantity: 10, baseUnitPrice: 5, markupUnit: 0 }] }): QuoteDetail => ({
    id: 'q1', number: 'QMS/2026-27/00001', status: 'pending', createdAt: '2027-01-02T09:00:00Z', createdBy: null, madeByYou: false, validUntil: '2027-01-09', note: null,
    approvedAt: null, approvedBy: null, closedAt: null, closedBy: null, closingReason: null, bill: null, workspace: { name: '', gstin: '' },
    location: { id: 'l1', name: 'Main store', address: '', city: '' }, party: null, subtotal: 170, discountTotal: 0, taxTotal: 0, grandTotal: 170,
    items: [
      { lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 2, unitPrice: 60, lineGross: 120, lineDiscount: 0, taxRatePct: 0, lineTax: 0, lineTotal: 120 },
      { lineNo: 2, productName: 'Nut', variantName: '', unitSymbol: 'pc', quantity: 10, unitPrice: 5, lineGross: 50, lineDiscount: 0, taxRatePct: 0, lineTax: 0, lineTotal: 50 }
    ],
    referral
  });
  function create(detail: QuoteDetail, editable = true): QuoteReferralComponent {
    TestBed.configureTestingModule({
      providers: [{ provide: QuotesService, useValue: quotes }, { provide: PartiesService, useValue: parties }, { provide: Notifier, useValue: notifier }]
    });
    const fixture = TestBed.createComponent(QuoteReferralComponent);
    fixture.componentRef.setInput('quote', detail);
    fixture.componentRef.setInput('editable', editable);
    fixture.detectChanges();
    return fixture.componentInstance;
  }
  beforeEach(() => {
    quotes = jasmine.createSpyObj<QuotesService>('QuotesService', ['setReferral']);
    quotes.setReferral.and.resolveTo();
    parties = jasmine.createSpyObj<PartiesService>('PartiesService', ['list']);
    parties.list.and.resolveTo({ rows: [{ id: 'r1', name: 'Raju', phone: '98300', isActive: true } as any, { id: 'r2', name: 'Old', phone: '', isActive: false } as any], total: 2 });
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });
  it('lists the lines with their base prices and loads active contractors only while editable', async () => {
    const component = create(quote());
    await Promise.resolve();
    await Promise.resolve();
    expect(component.rows.map(row => [row.name, row.basePrice])).toEqual([['Bolt 8 mm', 60], ['Nut', 5]]);
    expect(parties.list).toHaveBeenCalledWith(jasmine.objectContaining({ kind: 'contractor', includeInactive: false }));
    expect(component.contractors.map(row => row.name)).toEqual(['Raju']);
    TestBed.resetTestingModule();
    parties.list.calls.reset();
    create(quote(), false);
    expect(parties.list).not.toHaveBeenCalled();
  });
  it('adds up the fee from the markup per unit and the quantity', () => {
    const component = create(quote());
    component.rows[0].markup = '20';
    component.rows[1].markup = '1.5';
    expect(component.total).toBe(40 + 15);
    expect(component.markupOf(component.rows[0])).toBe(20);
  });
  it('needs a contractor for any fee, and refuses a markup over the price or below zero', () => {
    const component = create(quote());
    component.rows[0].markup = '20';
    expect(component.problems).toEqual(['Choose the contractor who is owed the fee.']);
    component.referrerId = 'r1';
    expect(component.problems).toEqual([]);
    component.rows[1].markup = '6';
    expect(component.rowError(component.rows[1])).toBe('At most the price (5.00).');
    component.rows[1].markup = '-1';
    expect(component.rowError(component.rows[1])).toBe('Enter an amount of 0 or more.');
    component.rows[1].markup = 'abc';
    expect(component.rowError(component.rows[1])).toBe('Enter an amount of 0 or more.');
    expect(component.problems).toEqual(['Fix the markups marked in red.']);
  });
  it('saves only the lines with a markup, then tells the page', async () => {
    const component = create(quote());
    const saved = jasmine.createSpy('saved');
    component.saved.subscribe(saved);
    component.referrerId = 'r1';
    component.rows[0].markup = '20';
    await component.save();
    expect(quotes.setReferral).toHaveBeenCalledOnceWith('q1', 'r1', [{ lineNo: 1, markupPerUnit: 20 }]);
    expect(notifier.info).toHaveBeenCalled();
    expect(saved).toHaveBeenCalled();
  });
  it('does not save while there is a problem', async () => {
    const component = create(quote());
    component.rows[0].markup = '20';
    await component.save();
    expect(quotes.setReferral).not.toHaveBeenCalled();
    expect(component.touched).toBeTrue();
  });
  it('removes the whole fee with an empty list', async () => {
    const component = create(quote({ referrer: { id: 'r1', name: 'Raju', phone: '' }, markupTotal: 40, lines: [{ lineNo: 1, quantity: 2, baseUnitPrice: 60, markupUnit: 20 }] } as any));
    expect(component.rows[0].markup).toBe('20');
    await component.clear();
    expect(quotes.setReferral).toHaveBeenCalledOnceWith('q1', null, []);
  });
  it('shows the database sentence when saving is refused', async () => {
    spyOn(console, 'error');
    quotes.setReferral.and.rejectWith({ code: 'P0001', message: 'Choose an active contractor.' });
    const component = create(quote());
    component.referrerId = 'r1';
    component.rows[0].markup = '1';
    await component.save();
    expect(component.error).toBe('Choose an active contractor.');
    expect(component.saving).toBeFalse();
  });
});
