import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../supabase.service';
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
  let service: DashboardService;
  let supabase: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(DashboardService);
  });

  it('maps the headline numbers and keeps hidden figures null', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ products: 12, products_added_30d: 3, variants: null, locations: null, stock_value: '1020.00000', low_variants: null, out_variants: null }],
      error: null
    } as any);
    const kpis = await service.kpis();
    expect(supabase.rpc).toHaveBeenCalledWith('dashboard_kpis');
    expect(kpis).toEqual({ products: 12, productsAdded30d: 3, variants: null, locations: null, stockValue: 1020, lowVariants: null, outVariants: null });
  });

  it('reads the cost value, which is null without permission', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.stockCostValue()).toBeNull();
    supabase.rpc.and.resolveTo({ data: '680.00000', error: null } as any);
    expect(await service.stockCostValue()).toBe(680);
  });

  it('reads the monthly series for the months asked', async () => {
    supabase.rpc.and.resolveTo({ data: [{ month: '2027-01-01', stock_in: '100', stock_out: '40.5' }], error: null } as any);
    expect(await service.movementSeries(6)).toEqual([{ month: '2027-01-01', stockIn: 100, stockOut: 40.5 }]);
    expect(supabase.rpc).toHaveBeenCalledWith('stock_movement_series', { p_months: 6 });
  });

  it('reads recent activity', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ id: 'm1', created_at: '2027-01-02T09:25:00Z', reason: 'opening', change: '10', quantity_after: '10', product_name: 'Bolt',
        variant_name: '8 mm', unit_symbol: 'pc', location_name: 'Main store', note: null }],
      error: null
    } as any);
    const items = await service.recentActivity(5);
    expect(supabase.rpc).toHaveBeenCalledWith('recent_stock_activity', { p_limit: 5 });
    expect(items[0]).toEqual(jasmine.objectContaining({ id: 'm1', change: 10, productName: 'Bolt', note: '' }));
  });

  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.kpis()).toBeRejectedWithError('offline');
    await expectAsync(service.movementSeries()).toBeRejectedWithError('offline');
  });
});
