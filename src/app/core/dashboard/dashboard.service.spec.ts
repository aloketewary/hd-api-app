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

  it('reads the sales summary as numbers, and zeros when there is no row', async () => {
    supabase.rpc.and.resolveTo({ data: [{ bills_today: 3, sales_today: '230.00', collected_today: '200.00', sales_yesterday: '100.00', credit_outstanding: '30.00' }], error: null } as any);
    expect(await service.salesSummary()).toEqual({ billsToday: 3, salesToday: 230, collectedToday: 200, salesYesterday: 100, creditOutstanding: 30 });
    expect(supabase.rpc).toHaveBeenCalledWith('sales_summary');
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.salesSummary()).toEqual({ billsToday: 0, salesToday: 0, collectedToday: 0, salesYesterday: 0, creditOutstanding: 0 });
  });

  it('reads the daily sales for the days asked', async () => {
    supabase.rpc.and.resolveTo({ data: [{ day: '2027-01-01', sales: '120.50', bills: 2 }], error: null } as any);
    expect(await service.salesSeries(7)).toEqual([{ day: '2027-01-01', sales: 120.5, bills: 2 }]);
    expect(supabase.rpc).toHaveBeenCalledWith('sales_series', { p_days: 7 });
  });

  it('reads the top products', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ variant_id: 'v1', product_name: 'Bolt', variant_name: null, unit_symbol: 'pc', quantity: '3.000', revenue: '180.00', bills: 2 }],
      error: null
    } as any);
    expect(await service.topProducts(30, 5)).toEqual([{ variantId: 'v1', productName: 'Bolt', variantName: '', unitSymbol: 'pc', quantity: 3, revenue: 180, bills: 2 }]);
    expect(supabase.rpc).toHaveBeenCalledWith('top_products', { p_days: 30, p_limit: 5 });
  });
  it('reads this month\'s sales and the target, with no target as null', async () => {
    supabase.rpc.and.resolveTo({ data: [{ target: '100000.00', sales_month: '71300', day_of_month: 12, days_in_month: 31 }], error: null } as any);
    expect(await service.salesTarget()).toEqual({ target: 100000, salesMonth: 71300, dayOfMonth: 12, daysInMonth: 31 });
    expect(supabase.rpc).toHaveBeenCalledWith('sales_target_progress');
    supabase.rpc.and.resolveTo({ data: [{ target: null, sales_month: 0, day_of_month: 1, days_in_month: 30 }], error: null } as any);
    expect((await service.salesTarget()).target).toBeNull();
  });
});
