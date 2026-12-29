import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { PreferencesService, preferencesErrorMessage } from './preferences.service';

describe('PreferencesService', () => {
  let service: PreferencesService;
  let upsert: jasmine.Spy;
  let inFilter: jasmine.Spy;
  let tenants: { current: () => unknown; refreshCurrent: jasmine.Spy };

  beforeEach(() => {
    upsert = jasmine.createSpy('upsert').and.resolveTo({ error: null });
    inFilter = jasmine.createSpy('in').and.resolveTo({ error: null });
    const eq = jasmine.createSpy('eq').and.returnValue({ in: inFilter });
    const supabase = { from: () => ({ upsert, delete: () => ({ eq }) }) };
    tenants = { current: () => ({ id: 't1', preferences: { DATE_FORMAT: 'dmy' } }), refreshCurrent: jasmine.createSpy('refresh').and.resolveTo() };
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }, { provide: TenantService, useValue: tenants }] });
    service = TestBed.inject(PreferencesService);
  });

  it('reads the preferences of the open workspace', () => {
    expect(service.current()).toEqual({ DATE_FORMAT: 'dmy' });
  });

  it('writes the filled values, removes the empty ones, then reads the workspace again', async () => {
    await service.save({ DATE_FORMAT: ' ymd ', CURRENCY_SYMBOL: '', BILL_FOOTER: '   ' });
    expect(upsert).toHaveBeenCalledOnceWith(
      [{ tenant_id: 't1', used_for: 'PREFERENCE', key: 'DATE_FORMAT', value: 'ymd', is_active: true }],
      { onConflict: 'tenant_id,used_for,key' }
    );
    expect(inFilter).toHaveBeenCalledWith('key', ['CURRENCY_SYMBOL', 'BILL_FOOTER']);
    expect(tenants.refreshCurrent).toHaveBeenCalled();
  });

  it('does not write when every value is empty, and does not delete when none is', async () => {
    await service.save({ BILL_FOOTER: '' });
    expect(upsert).not.toHaveBeenCalled();
    upsert.calls.reset();
    inFilter.calls.reset();
    await service.save({ DATE_FORMAT: 'dmy' });
    expect(inFilter).not.toHaveBeenCalled();
  });

  it('throws what the database refuses with, and does not read the workspace again', async () => {
    upsert.and.resolveTo({ error: { code: '23514', message: 'violates check constraint' } });
    await expectAsync(service.save({ DATE_FORMAT: 'x' })).toBeRejected();
    expect(tenants.refreshCurrent).not.toHaveBeenCalled();
  });

  it('explains a refused value in plain words', () => {
    expect(preferencesErrorMessage({ code: '23514', message: 'x' })).toContain('not allowed');
    expect(preferencesErrorMessage({ code: '42501', message: 'x' })).toBe('You are not allowed to change the settings.');
    expect(preferencesErrorMessage(new Error('x'))).toBe('The settings could not be saved. Try again.');
  });
});
