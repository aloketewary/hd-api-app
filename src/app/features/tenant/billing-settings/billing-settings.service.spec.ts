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
    expect(await service.load()).toEqual({ gstin: '', fyStartMonth: 4, timezone: 'Asia/Kolkata' });
    expect(supabase.rpc).toHaveBeenCalledWith('get_billing_settings');
  });

  it('saves with the database parameter names', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.save({ gstin: '27AAPFU0939F1ZV', fyStartMonth: 1, timezone: 'Asia/Dubai' });
    expect(supabase.rpc).toHaveBeenCalledWith('save_billing_settings', { p_gstin: '27AAPFU0939F1ZV', p_fy_start_month: 1, p_timezone: 'Asia/Dubai' });
  });

  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.load()).toBeRejectedWithError('offline');
    await expectAsync(service.save({ gstin: '', fyStartMonth: 4, timezone: 'UTC' })).toBeRejectedWithError('offline');
  });
});
