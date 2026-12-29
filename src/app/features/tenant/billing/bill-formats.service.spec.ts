import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { BillFormatsService } from './bill-formats.service';
describe('BillFormatsService', () => {
  let supabase: jasmine.SpyObj<SupabaseService>;
  let service: BillFormatsService;
  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc', 'from']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(BillFormatsService);
  });
  it('lists the formats each location stores', async () => {
    const order2 = Promise.resolve({ data: [
      { id: 'l1', name: 'Main store', is_active: true, bill_formats: ['a4-classic', 'thermal-80'], default_bill_format: 'thermal-80' },
      { id: 'l2', name: 'Old', is_active: false, bill_formats: null, default_bill_format: null }
    ], error: null });
    const select = jasmine.createSpy('select').and.returnValue({ order: () => ({ order: () => order2 }) });
    supabase.from.and.returnValue({ select } as any);
    const rows = await service.list();
    expect(select).toHaveBeenCalledWith('id, name, is_active, bill_formats, default_bill_format');
    expect(rows[0]).toEqual({ id: 'l1', name: 'Main store', isActive: true, formatIds: ['a4-classic', 'thermal-80'], defaultId: 'thermal-80' });
    expect(rows[1].formatIds).toEqual([]);
  });
  it('reads what one location offers, and offers A4 when it cannot be read', async () => {
    const maybeSingle = jasmine.createSpy('maybeSingle').and.resolveTo({ data: { bill_formats: ['thermal-58'], default_bill_format: 'thermal-58' }, error: null });
    supabase.from.and.returnValue({ select: () => ({ eq: () => ({ maybeSingle }) }) } as any);
    expect((await service.forLocation('l1')).defaultFormat.id).toBe('thermal-58');
    maybeSingle.and.resolveTo({ data: null, error: null });
    expect((await service.forLocation('l1')).defaultFormat.id).toBe('a4-classic');
    maybeSingle.and.resolveTo({ data: null, error: { message: 'x' } });
    await expectAsync(service.forLocation('l1')).toBeRejected();
  });
  it('saves through the database function', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.save('l1', ['thermal-80'], 'thermal-80');
    expect(supabase.rpc).toHaveBeenCalledWith('set_location_bill_formats', { p_location_id: 'l1', p_formats: ['thermal-80'], p_default: 'thermal-80' });
    supabase.rpc.and.resolveTo({ data: null, error: { code: 'P0001', message: 'Choose at least one bill format.' } } as any);
    await expectAsync(service.save('l1', [], 'x')).toBeRejected();
  });
});
