import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { QuotesService } from './quotes.service';

describe('QuotesService', () => {
  let service: QuotesService;
  let supabase: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(QuotesService);
  });

  it('sends the lines, validity and note with the database names, and never a price', async () => {
    supabase.rpc.and.resolveTo({ data: 'q1', error: null } as any);
    const id = await service.create({
      requestId: 'r1', locationId: 'l1', partyId: 'p1', lines: [{ variantId: 'v1', quantity: 2, discount: 3 }], validDays: 15, note: 'Friday'
    });
    expect(id).toBe('q1');
    expect(supabase.rpc).toHaveBeenCalledWith('create_quote', {
      p_request_id: 'r1', p_location_id: 'l1', p_party_id: 'p1',
      p_lines: [{ variant_id: 'v1', quantity: 2, discount: 3 }], p_valid_days: 15, p_note: 'Friday'
    });
  });

  it('approves, rejects and cancels', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.approve('q1');
    await service.reject('q1', 'Too high');
    await service.cancel('q1', 'Withdrawn');
    expect(supabase.rpc.calls.allArgs()).toEqual([
      ['approve_quote', { p_quote_id: 'q1' }],
      ['reject_quote', { p_quote_id: 'q1', p_reason: 'Too high' }],
      ['cancel_quote', { p_quote_id: 'q1', p_reason: 'Withdrawn' }]
    ]);
  });

  it('bills a quotation with payments and returns the bill id', async () => {
    supabase.rpc.and.resolveTo({ data: 'b1', error: null } as any);
    expect(await service.billFromQuote('r2', 'q1', [{ mode: 'cash', amount: 100, reference: '' }])).toBe('b1');
    expect(supabase.rpc).toHaveBeenCalledWith('bill_from_quote', { p_request_id: 'r2', p_quote_id: 'q1', p_payments: [{ mode: 'cash', amount: 100, reference: '' }] });
  });

  it('reads a page and the total, and treats an unknown status as pending', async () => {
    supabase.rpc.and.resolveTo({
      data: [
        { id: 'q1', number: 'QMS/2026-27/00001', created_at: '2027-01-02T09:00:00Z', status: 'expired', valid_until: '2027-01-01', location_name: 'Main store', party_name: 'Ramesh', item_count: 2, grand_total: '138.06', total_count: 6 },
        { id: 'q2', number: 'QMS/2026-27/00002', created_at: '2027-01-02T10:00:00Z', status: 'weird', valid_until: '2027-02-01', location_name: 'Main store', party_name: null, item_count: 1, grand_total: 5, total_count: 6 }
      ],
      error: null
    } as any);
    const page = await service.list({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 });
    expect(supabase.rpc).toHaveBeenCalledWith('list_quotes', { p_search: '', p_status: 'all', p_from: null, p_to: null, p_limit: 25, p_offset: 0 });
    expect(page.total).toBe(6);
    expect(page.rows[0]).toEqual(jasmine.objectContaining({ status: 'expired', validUntil: '2027-01-01', grandTotal: 138.06, partyName: 'Ramesh' }));
    expect(page.rows[1].status).toBe('pending');
    expect(page.rows[1].partyName).toBeNull();
  });

  it('reads an empty page', async () => {
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.list({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 })).toEqual({ rows: [], total: 0 });
  });

  it('reads one quotation, and null when it is not there', async () => {
    supabase.rpc.and.resolveTo({
      data: {
        id: 'q1', number: 'QMS/2026-27/00001', status: 'approved', storedStatus: 'approved', createdAt: '2027-01-02T09:00:00Z', createdBy: 'Sales A', madeByYou: true,
        validUntil: '2027-01-09', note: null, approvedAt: '2027-01-02T10:00:00Z', approvedBy: 'Manager A', closedAt: null, closedBy: null, closingReason: null, bill: null,
        workspace: { name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' },
        location: { id: 'l1', name: 'Main store', address: null, city: 'Pune' },
        party: { id: 'p1', name: 'Ramesh', phone: null, gstin: null, address: null, city: null },
        subtotal: 120, discountTotal: 3, taxTotal: 21.06, grandTotal: 138.06,
        items: [{ lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 2, unitPrice: 60, lineGross: 120, lineDiscount: 3, taxRatePct: 18, lineTax: 21.06, lineTotal: 138.06 }]
      },
      error: null
    } as any);
    const quote = await service.get('q1');
    expect(quote?.status).toBe('approved');
    expect(quote?.madeByYou).toBeTrue();
    expect(quote?.location.address).toBe('');
    expect(quote?.workspace).toEqual({ name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' });
    expect(quote?.party?.phone).toBe('');
    expect(quote?.bill).toBeNull();
    expect(quote?.items[0].lineTotal).toBe(138.06);
    expect(quote?.referral).toBeNull();
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.get('nope')).toBeNull();
  });
  it('reads the private referral side when the database sends it, and sets it with the database names', async () => {
    supabase.rpc.and.resolveTo({
      data: {
        id: 'q1', number: 'QMS/2026-27/00001', status: 'pending', createdAt: '2027-01-02T09:00:00Z', validUntil: '2027-01-09',
        location: { id: 'l1', name: 'Main store' }, party: null, subtotal: 160, discountTotal: 0, taxTotal: 28.8, grandTotal: 188.8, items: [],
        referral: { referrer: { id: 'r1', name: 'Raju', phone: null }, markupTotal: '40.00', lines: [{ lineNo: 1, quantity: '2.000', baseUnitPrice: '60.00', markupUnit: '20.00' }] }
      },
      error: null
    } as any);
    const quote = await service.get('q1');
    expect(quote?.referral).toEqual({ referrer: { id: 'r1', name: 'Raju', phone: '' }, markupTotal: 40, lines: [{ lineNo: 1, quantity: 2, baseUnitPrice: 60, markupUnit: 20 }] });
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.setReferral('q1', 'r1', [{ lineNo: 1, markupPerUnit: 20 }]);
    expect(supabase.rpc).toHaveBeenCalledWith('set_quote_referral', { p_quote_id: 'q1', p_referrer_party_id: 'r1', p_markups: [{ line_no: 1, markup_per_unit: 20 }] });
    await service.setReferral('q1', null, []);
    expect(supabase.rpc).toHaveBeenCalledWith('set_quote_referral', { p_quote_id: 'q1', p_referrer_party_id: null, p_markups: [] });
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.setReferral('q1', null, [])).toBeRejectedWithError('offline');
  });

  it('reads the dashboard summary as numbers, and zeros when there is no row', async () => {
    supabase.rpc.and.resolveTo({ data: [{ pending_count: 2, pending_value: '500.00', approved_count: 1, approved_value: '1000.00' }], error: null } as any);
    expect(await service.summary()).toEqual({ pendingCount: 2, pendingValue: 500, approvedCount: 1, approvedValue: 1000 });
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.summary()).toEqual({ pendingCount: 0, pendingValue: 0, approvedCount: 0, approvedValue: 0 });
  });

  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.approve('q1')).toBeRejectedWithError('offline');
    await expectAsync(service.summary()).toBeRejectedWithError('offline');
  });
});
