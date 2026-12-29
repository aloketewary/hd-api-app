import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { BillsService, billErrorMessage } from './bills.service';

describe('BillsService', () => {
  let service: BillsService;
  let supabase: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(BillsService);
  });

  it('lists the locations a person may sell from', async () => {
    supabase.rpc.and.resolveTo({ data: [{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }], error: null } as any);
    expect(await service.listLocations()).toEqual([{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }]);
    expect(supabase.rpc).toHaveBeenCalledWith('list_my_locations');
  });

  it('searches items for a location and reads prices and stock as numbers', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ variant_id: 'v1', product_name: 'Bolt', local_name: null, variant_name: '8 mm', code: 'BT-1', unit_symbol: 'pc',
        unit_price: '300.00', list_price: '350.00', on_sale: true, tax_rate_pct: '18.00', available: '12.500', elsewhere: '7.000' }],
      error: null
    } as any);
    const items = await service.searchItems('l1', 'bolt', 10);
    expect(supabase.rpc).toHaveBeenCalledWith('search_sellable_items', { p_location_id: 'l1', p_search: 'bolt', p_limit: 10 });
    expect(items[0]).toEqual({ variantId: 'v1', productName: 'Bolt', localName: null, variantName: '8 mm', code: 'BT-1', unitSymbol: 'pc',
      unitPrice: 300, listPrice: 350, onSale: true, taxRatePct: 18, available: 12.5, elsewhere: 7 });
  });

  it('reads where an item is in stock', async () => {
    supabase.rpc.and.resolveTo({ data: [
      { location_id: 'l2', location_name: 'Depot', kind: 'warehouse', quantity: '12.000' },
      { location_id: 'l3', location_name: 'Market store', kind: 'store', quantity: '2.500' }
    ], error: null } as any);
    const rows = await service.availability('v1');
    expect(supabase.rpc).toHaveBeenCalledWith('item_availability', { p_variant_id: 'v1' });
    expect(rows).toEqual([
      { locationId: 'l2', locationName: 'Depot', kind: 'warehouse', quantity: 12 },
      { locationId: 'l3', locationName: 'Market store', kind: 'store', quantity: 2.5 }
    ]);
  });
  it('sends lines and payments with the database names and never a price', async () => {
    supabase.rpc.and.resolveTo({ data: 'b1', error: null } as any);
    const id = await service.create({
      requestId: 'r1', locationId: 'l1', partyId: null,
      lines: [{ variantId: 'v1', quantity: 2, discount: 3 }],
      payments: [{ mode: 'upi', amount: 50, reference: 'UTR1' }]
    });
    expect(id).toBe('b1');
    expect(supabase.rpc).toHaveBeenCalledWith('create_bill', {
      p_request_id: 'r1', p_location_id: 'l1', p_party_id: null,
      p_lines: [{ variant_id: 'v1', quantity: 2, discount: 3 }],
      p_payments: [{ mode: 'upi', amount: 50, reference: 'UTR1' }]
    });
  });

  it('voids with a reason', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.void('b1', 'Wrong customer');
    expect(supabase.rpc).toHaveBeenCalledWith('void_bill', { p_bill_id: 'b1', p_reason: 'Wrong customer' });
  });

  it('reads a page of bills with the totals of the range', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ id: 'b1', number: 'MS/2026-27/00001', created_at: '2027-01-02T09:00:00Z', status: 'final', location_name: 'Main store',
        party_name: null, item_count: 3, grand_total: '491.60', paid_total: '491.60', balance: '0.00', total_count: 7, range_total: '3000.00', range_balance: '120.00' }],
      error: null
    } as any);
    const page = await service.list({ search: '', status: 'all', from: '2027-01-01', to: null, limit: 25, offset: 0 });
    expect(supabase.rpc).toHaveBeenCalledWith('list_bills', { p_search: '', p_status: 'all', p_from: '2027-01-01', p_to: null, p_limit: 25, p_offset: 0 });
    expect(page.total).toBe(7);
    expect(page.rangeTotal).toBe(3000);
    expect(page.rangeBalance).toBe(120);
    expect(page.rows[0]).toEqual(jasmine.objectContaining({ number: 'MS/2026-27/00001', partyName: null, itemCount: 3, grandTotal: 491.6 }));
  });

  it('reads an empty page', async () => {
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.list({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 })).toEqual({ rows: [], total: 0, rangeTotal: 0, rangeBalance: 0 });
  });

  it('reads one bill, and null when it is not there', async () => {
    supabase.rpc.and.resolveTo({
      data: {
        id: 'b1', number: 'MS/2026-27/00001', status: 'voided', createdAt: '2027-01-02T09:00:00Z', voidedAt: '2027-01-02T10:00:00Z', voidReason: 'Mistake',
        workspace: { name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' },
        location: { id: 'l1', name: 'Main store', address: null, city: 'Pune' },
        party: { id: 'p1', name: 'Ramesh', phone: null, gstin: null, address: null, city: null },
        subtotal: 120, discountTotal: 0, taxTotal: 21.6, grandTotal: 141.6, paidTotal: 100, balance: 41.6,
        items: [{ lineNo: 1, productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 2, unitPrice: 60, lineGross: 120, lineDiscount: 0, taxRatePct: 18, lineTax: 21.6, lineTotal: 141.6 }],
        payments: [{ mode: 'cash', amount: 100, reference: null }]
      },
      error: null
    } as any);
    const bill = await service.get('b1');
    expect(bill?.status).toBe('voided');
    expect(bill?.location.address).toBe('');
    expect(bill?.workspace).toEqual({ name: 'Acme Hardware', gstin: '27AAAAA0000A1Z5' });
    expect(bill?.party?.phone).toBe('');
    expect(bill?.items[0].lineTotal).toBe(141.6);
    expect(bill?.payments[0]).toEqual({ mode: 'cash', amount: 100, reference: '' });
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.get('nope')).toBeNull();
  });

  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.create({ requestId: 'r', locationId: 'l', partyId: null, lines: [], payments: [] })).toBeRejectedWithError('offline');
    await expectAsync(service.list({ search: '', status: 'all', from: null, to: null, limit: 1, offset: 0 })).toBeRejectedWithError('offline');
  });

  it('shows the database sentence, a permission message, or the fallback', () => {
    expect(billErrorMessage({ code: 'P0001', message: 'Not enough stock for: Bolt (1 pc here).' })).toBe('Not enough stock for: Bolt (1 pc here).');
    expect(billErrorMessage({ code: '42501', message: 'x' })).toBe('You are not allowed to do that.');
    expect(billErrorMessage({ message: 'permission denied for function create_bill' })).toBe('You are not allowed to do that.');
    expect(billErrorMessage(new Error('boom'))).toBe('The bill could not be saved. Try again.');
  });
});
