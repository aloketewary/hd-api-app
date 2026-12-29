import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { PartiesService, SavePartyRequest, partyErrorMessage } from './parties.service';

describe('PartiesService', () => {
  let service: PartiesService;
  let supabase: jasmine.SpyObj<SupabaseService>;
  const request: SavePartyRequest = {
    name: 'Ramesh', phone: '98200', email: '', gstin: '', address: '', city: 'Pune', notes: '',
    isCustomer: true, isContractor: false, isSupplier: true, isActive: true
  };

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(PartiesService);
  });

  it('reads a page and the total behind it', async () => {
    supabase.rpc.and.resolveTo({
      data: [{ id: 'p1', name: 'Ramesh', phone: null, email: null, gstin: '27AAPFU0939F1ZV', address: null, city: 'Pune', notes: null,
        is_customer: true, is_contractor: false, is_supplier: true, is_active: true, total_count: 9 }],
      error: null
    } as any);
    const page = await service.list({ search: 'ram', kind: 'supplier', includeInactive: true, limit: 25, offset: 0 });
    expect(supabase.rpc).toHaveBeenCalledWith('list_parties', { p_search: 'ram', p_kind: 'supplier', p_include_inactive: true, p_limit: 25, p_offset: 0 });
    expect(page.total).toBe(9);
    expect(page.rows[0]).toEqual(jasmine.objectContaining({ id: 'p1', phone: '', gstin: '27AAPFU0939F1ZV', isSupplier: true, isContractor: false }));
  });

  it('reads an empty page', async () => {
    supabase.rpc.and.resolveTo({ data: [], error: null } as any);
    expect(await service.list({ search: '', kind: 'all', includeInactive: false, limit: 25, offset: 0 })).toEqual({ rows: [], total: 0 });
  });

  it('saves with the database parameter names and returns the id', async () => {
    supabase.rpc.and.resolveTo({ data: 'p9', error: null } as any);
    expect(await service.save(null, request)).toBe('p9');
    expect(supabase.rpc).toHaveBeenCalledWith('save_party', jasmine.objectContaining({
      p_party_id: null, p_name: 'Ramesh', p_city: 'Pune', p_is_customer: true, p_is_contractor: false, p_is_supplier: true, p_is_active: true
    }));
  });

  it('throws what the database reports', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await expectAsync(service.save('p1', request)).toBeRejectedWithError('offline');
    await expectAsync(service.list({ search: '', kind: 'all', includeInactive: false, limit: 1, offset: 0 })).toBeRejectedWithError('offline');
  });

  it('shows the database sentence, a permission message, or the fallback', () => {
    expect(partyErrorMessage({ code: 'P0001', message: 'Enter a valid email address.' })).toBe('Enter a valid email address.');
    expect(partyErrorMessage({ code: '42501', message: 'x' })).toBe('You are not allowed to change contacts.');
    expect(partyErrorMessage({ message: 'new row violates row-level security policy' })).toBe('You are not allowed to change contacts.');
    expect(partyErrorMessage(new Error('boom'))).toBe('The contact could not be saved. Try again.');
    expect(partyErrorMessage(new Error('boom'), 'Custom')).toBe('Custom');
  });
});
