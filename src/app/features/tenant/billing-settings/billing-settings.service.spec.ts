import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { BillingSettingsService } from './billing-settings.service';

describe('BillingSettingsService', () => {
  let service: BillingSettingsService;
  let supabase: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(BillingSettingsService);
  });

  it('reads the settings, with a blank GSTIN when none is set', async () => {
    supabase.rpc.and.resolveTo({ data: [{ gstin: null, fy_start_month: 4, timezone: 'Asia/Kolkata' }], error: null } as any);
    expect(await service.load()).toEqual({ gstin: '', fyStartMonth: 4, timezone: 'Asia/Kolkata', monthlySalesTarget: null });
    supabase.rpc.and.resolveTo({ data: [{ gstin: null, fy_start_month: 4, timezone: 'UTC', monthly_sales_target: '250000.00' }], error: null } as any);
    expect((await service.load()).monthlySalesTarget).toBe(250000);
    expect(supabase.rpc).toHaveBeenCalledWith('get_billing_settings');
  });

  it('saves with the database parameter names', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.save({ gstin: '27AAPFU0939F1ZV', fyStartMonth: 1, timezone: 'Asia/Dubai', monthlySalesTarget: 90000 });
    expect(supabase.rpc).toHaveBeenCalledWith('save_billing_settings', { p_gstin: '27AAPFU0939F1ZV', p_fy_start_month: 1, p_timezone: 'Asia/Dubai', p_monthly_sales_target: 90000 });
  });

  it('saves only the fields given, keeping what is stored for the rest', async () => {
    supabase.rpc.and.callFake(((fn: string) => Promise.resolve(fn === 'get_billing_settings'
      ? { data: [{ gstin: '27AAPFU0939F1ZV', fy_start_month: 4, timezone: 'Asia/Kolkata', monthly_sales_target: '1000' }], error: null }
      : { data: null, error: null })) as any);
    const saved = await service.savePartial({ timezone: 'Asia/Dubai' });
    expect(saved).toEqual({ gstin: '27AAPFU0939F1ZV', fyStartMonth: 4, timezone: 'Asia/Dubai', monthlySalesTarget: 1000 });
    expect(supabase.rpc).toHaveBeenCalledWith('save_billing_settings', { p_gstin: '27AAPFU0939F1ZV', p_fy_start_month: 4, p_timezone: 'Asia/Dubai', p_monthly_sales_target: 1000 });
  });
  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.load()).toBeRejectedWithError('offline');
    await expectAsync(service.save({ gstin: '', fyStartMonth: 4, timezone: 'UTC', monthlySalesTarget: null })).toBeRejectedWithError('offline');
  });
});
