import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../shared/service/supabase/supabase.service';
import { functionErrorMessage, PlatformService } from './platform.service';

describe('PlatformService', () => {
  let service: PlatformService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let invoke: jasmine.Spy;

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc', 'getSession', 'signIn', 'signOut']);
    invoke = jasmine.createSpy('invoke');
    Object.defineProperty(supabaseSpy, 'client', { get: () => ({ functions: { invoke } }) });
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabaseSpy }] });
    service = TestBed.inject(PlatformService);
  });

  it('is not a platform admin without a session, and does not ask the database', async () => {
    supabaseSpy.getSession.and.resolveTo({ data: { session: null }, error: null } as any);
    expect(await service.isPlatformAdmin()).toBeFalse();
    expect(supabaseSpy.rpc).not.toHaveBeenCalled();
  });

  it('asks the database when a session exists', async () => {
    supabaseSpy.getSession.and.resolveTo({ data: { session: {} }, error: null } as any);
    supabaseSpy.rpc.and.resolveTo({ data: true, error: null } as any);
    expect(await service.isPlatformAdmin()).toBeTrue();
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('is_platform_admin');
  });

  it('signs a non-platform account out right after sign-in', async () => {
    supabaseSpy.signIn.and.resolveTo({ error: null } as any);
    supabaseSpy.getSession.and.resolveTo({ data: { session: {} }, error: null } as any);
    supabaseSpy.rpc.and.resolveTo({ data: false, error: null } as any);
    supabaseSpy.signOut.and.resolveTo({ error: null } as any);
    await expectAsync(service.signIn('a@example.com', 'pw')).toBeRejectedWithError('This account is not a platform admin.');
    expect(supabaseSpy.signOut).toHaveBeenCalledTimes(1);
  });

  it('maps tenant rows', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: [
      { id: 't1', slug: 'nandi', name: 'Nandi', status: 'suspended', created_at: '2026-01-01', admin_email: 'a@example.com', user_count: '3' }
    ], error: null } as any);
    expect(await service.listTenants()).toEqual([
      { id: 't1', slug: 'nandi', name: 'Nandi', status: 'suspended', createdAt: '2026-01-01', adminEmail: 'a@example.com', userCount: 3 }
    ]);
  });

  it('sends the create request to the create-tenant function', async () => {
    invoke.and.resolveTo({ data: {}, error: null });
    const request = { name: 'Nandi', slug: 'nandi', adminEmail: 'a@example.com', adminFullName: 'A' };
    await service.createTenant(request);
    expect(invoke).toHaveBeenCalledOnceWith('create-tenant', { body: request });
  });

  it('shows the message the function sent', async () => {
    const context = new Response(JSON.stringify({ error: 'That workspace address is already used.' }), { status: 409 });
    invoke.and.resolveTo({ data: null, error: { context } });
    await expectAsync(service.createTenant({ name: 'N', slug: 'nandi', adminEmail: 'a@example.com', adminFullName: 'A' }))
      .toBeRejectedWithError('That workspace address is already used.');
  });

  it('falls back to a generic message when the function reply cannot be read', async () => {
    expect(await functionErrorMessage(new Error('boom'))).toBe('The workspace could not be created. Try again.');
    expect(await functionErrorMessage({ context: new Response('not json') })).toBe('The workspace could not be created. Try again.');
  });
});
