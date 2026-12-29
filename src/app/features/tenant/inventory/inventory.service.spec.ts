import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { InventoryService, formatQuantity, inventoryErrorMessage } from './inventory.service';

describe('InventoryService', () => {
  let service: InventoryService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc', 'from']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabaseSpy }] });
    service = TestBed.inject(InventoryService);
  });

  it('reads one page of stock and the total behind it', async () => {
    supabaseSpy.rpc.and.resolveTo({
      data: [
        { variant_id: 'v1', product_name: 'Hex nut', local_name: null, variant_name: 'M8', code: 'HN-8', unit_symbol: 'pc',
          location_id: 'l1', location_name: 'Main store', location_kind: 'store', quantity: '12.500', reorder_level: '20', status: 'low', total_count: 7 }
      ],
      error: null
    } as any);
    const page = await service.listStock({ search: 'nut', locationId: null, status: 'all', limit: 25, offset: 0 });
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('list_stock', { p_search: 'nut', p_location_id: null, p_status: 'all', p_limit: 25, p_offset: 0 });
    expect(page.total).toBe(7);
    expect(page.rows[0]).toEqual(jasmine.objectContaining({ variantId: 'v1', quantity: 12.5, reorderLevel: 20, status: 'low', locationKind: 'store' }));
  });

  it('reads locations with their bill prefix', async () => {
    const order = jasmine.createSpy('order').and.callFake(() => ({ order: () => Promise.resolve({ data: [
      { id: 'l1', name: 'Main store', kind: 'store', address: null, city: 'Pune', is_active: true, bill_prefix: 'MS' },
      { id: 'l2', name: 'Depot', kind: 'warehouse', address: '', city: '', is_active: true, bill_prefix: null }], error: null }) }));
    const select = jasmine.createSpy('select').and.returnValue({ order });
    supabaseSpy.from.and.returnValue({ select } as any);
    const rows = await service.listLocations();
    expect(select).toHaveBeenCalledWith('id, name, kind, address, city, is_active, bill_prefix');
    expect(rows.map(row => row.billPrefix)).toEqual(['MS', null]);
  });
  it('sets a bill prefix through the database function', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: { prefix: 'MAIN', startsNextYear: true }, error: null } as any);
    expect(await service.setBillPrefix('l1', 'main')).toEqual({ prefix: 'MAIN', startsNextYear: true });
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('set_location_bill_prefix', { p_location_id: 'l1', p_prefix: 'main' });
    supabaseSpy.rpc.and.resolveTo({ data: null, error: { code: 'P0001', message: 'taken' } } as any);
    await expectAsync(service.setBillPrefix('l1', 'ms')).toBeRejected();
  });
  it('receives a batch through the database function and reads the new buy price', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: { quantity: 100, buyPrice: 45 }, error: null } as any);
    const result = await service.receiveStock({ variantId: 'v1', locationId: 'l1', quantity: 50, unitCost: 50, sellingPrice: null, note: 'Lot 2' });
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('receive_stock', {
      p_variant_id: 'v1', p_location_id: 'l1', p_quantity: 50, p_unit_cost: 50, p_selling_price: null, p_note: 'Lot 2'
    });
    expect(result).toEqual({ quantity: 100, buyPrice: 45 });
    supabaseSpy.rpc.and.resolveTo({ data: { quantity: 100, buyPrice: null }, error: null } as any);
    expect((await service.receiveStock({ variantId: 'v1', locationId: 'l1', quantity: 5, unitCost: null, sellingPrice: null, note: '' })).buyPrice).toBeNull();
  });
  it('reads recent lots, with no cost for a person who may not see it', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: [
      { received_at: '2027-01-12T10:00:00Z', location_name: 'Main store', quantity: '50.000', unit_cost: '50.0000', note: 'Lot 2' },
      { received_at: '2027-01-02T10:00:00Z', location_name: 'Main store', quantity: '50.000', unit_cost: null, note: null }
    ], error: null } as any);
    const rows = await service.recentReceipts('v1');
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('recent_receipts', { p_variant_id: 'v1', p_limit: 5 });
    expect(rows.map(row => row.unitCost)).toEqual([50, null]);
    expect(rows[1].note).toBe('');
  });
  it('reads an empty page', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.listStock({ search: '', locationId: null, status: 'out', limit: 25, offset: 0 })).toEqual({ rows: [], total: 0 });
  });

  it('reads the summary counts', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: [{ out_variants: '2', low_variants: 1, variants: 30, locations: 3 }], error: null } as any);
    expect(await service.summary()).toEqual({ outVariants: 2, lowVariants: 1, variants: 30, locations: 3 });
  });

  it('counts stock and moves it through the database functions', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.setStock('v1', 'l1', 10, null, 'Recount');
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('set_stock', { p_variant_id: 'v1', p_location_id: 'l1', p_quantity: 10, p_reorder_level: null, p_note: 'Recount' });
    await service.transferStock('v1', 'l1', 'l2', 4, '');
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('transfer_stock', { p_variant_id: 'v1', p_from_location: 'l1', p_to_location: 'l2', p_quantity: 4, p_note: '' });
  });

  it('throws the database error', async () => {
    const failure = { code: 'P0001', message: 'Not enough stock at the source. It holds 25.000.' };
    supabaseSpy.rpc.and.resolveTo({ data: null, error: failure } as any);
    await expectAsync(service.transferStock('v1', 'l1', 'l2', 40, '')).toBeRejectedWith(failure);
  });
});

describe('inventoryErrorMessage', () => {
  it('shows the database sentence for a raised error', () => {
    expect(inventoryErrorMessage({ code: 'P0001', message: 'Choose two different locations.' })).toBe('Choose two different locations.');
  });
  it('explains a duplicate location name', () => {
    expect(inventoryErrorMessage({ code: '23505', message: 'duplicate key' })).toBe('A location with that name already exists.');
  });
  it('explains missing permission', () => {
    expect(inventoryErrorMessage({ code: '42501', message: 'new row violates row-level security policy' })).toBe('You are not allowed to do that.');
  });
  it('falls back for anything else', () => {
    expect(inventoryErrorMessage({ code: 'XX000', message: 'boom' })).toBe('The change could not be saved. Try again.');
  });
});

describe('formatQuantity', () => {
  it('drops decimals from whole numbers and trims trailing zeros', () => {
    expect(formatQuantity(12)).toBe('12');
    expect(formatQuantity(12.5)).toBe('12.5');
    expect(formatQuantity(0.125)).toBe('0.125');
  });
});
