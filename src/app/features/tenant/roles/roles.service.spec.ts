import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { RolesService } from './roles.service';

describe('RolesService', () => {
  let service: RolesService;
  let supabase: jasmine.SpyObj<SupabaseService>;

  beforeEach(() => {
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc', 'from']);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    service = TestBed.inject(RolesService);
  });

  it('saves a role without touching the discount limit when none is given', async () => {
    supabase.rpc.and.resolveTo({ data: 'r1', error: null } as any);
    await service.save('r1', 'Seller', '', ['products.view']);
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith('save_role', { p_role_id: 'r1', p_name: 'Seller', p_description: '', p_permissions: ['products.view'] });
  });

  it('sets the limit on the role that was edited', async () => {
    supabase.rpc.and.resolveTo({ data: 'r1', error: null } as any);
    await service.save('r1', 'Seller', '', ['discounts.apply'], 7.5);
    expect(supabase.rpc).toHaveBeenCalledWith('set_role_max_discount', { p_role_id: 'r1', p_pct: 7.5 });
  });

  it('sets the limit on a role it has just created, using the id the database returned', async () => {
    supabase.rpc.and.callFake(((name: string) => Promise.resolve({ data: name === 'save_role' ? 'new-id' : null, error: null })) as any);
    await service.save(null, 'Seller', '', ['discounts.apply'], 5);
    expect(supabase.rpc).toHaveBeenCalledWith('set_role_max_discount', { p_role_id: 'new-id', p_pct: 5 });
  });

  it('reports a refused role save without trying the limit', async () => {
    supabase.rpc.and.resolveTo({ data: null, error: { code: 'P0001', message: 'A role called "Seller" already exists.' } } as any);
    await expectAsync(service.save(null, 'Seller', '', [], 5)).toBeRejected();
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it('reports a refused limit', async () => {
    supabase.rpc.and.callFake(((name: string) => Promise.resolve(name === 'save_role'
      ? { data: 'r1', error: null }
      : { data: null, error: { code: 'P0001', message: 'A discount limit is between 0 and 100 percent.' } })) as any);
    await expectAsync(service.save('r1', 'Seller', '', ['discounts.apply'], 150)).toBeRejected();
  });
});
