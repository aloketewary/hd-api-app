import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Session } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';
import { TenantService } from '../tenant/tenant.service';
import { AuthService, TenantMismatchError } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let activeTenantId: string | undefined;
  let userRow: { tenant_id: string } | null;
  const session = { access_token: 'tok', user: { id: 'u1', email: 'a@example.com' } } as unknown as Session;

  beforeEach(() => {
    activeTenantId = 't1';
    userRow = { tenant_id: 't1' };
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['from', 'getSession', 'signOut', 'onAuthStateChange']);
    supabaseSpy.from.and.callFake(((table: string) => ({
      select: () => ({
        eq: () => table === 'users'
          ? { maybeSingle: () => Promise.resolve({ data: userRow, error: null }) }
          : Promise.resolve({ data: [{ roles: { name: 'ROLE_ADMIN' } }], error: null })
      })
    })) as any);
    supabaseSpy.getSession.and.resolveTo({ data: { session }, error: null } as any);
    supabaseSpy.signOut.and.resolveTo({ error: null } as any);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: supabaseSpy },
        { provide: Router, useValue: jasmine.createSpyObj<Router>('Router', ['navigate']) },
        { provide: TenantService, useValue: { get current() { return activeTenantId ? { id: activeTenantId } : null; }, link: (p: string) => p } },
      ]
    });
    service = TestBed.inject(AuthService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('maps a session of a member of the active tenant', async () => {
    const login = await service.toLoginResponse(session);
    expect(login.roles).toEqual(['ROLE_ADMIN']);
  });

  it('rejects an account of another tenant', async () => {
    userRow = { tenant_id: 't2' };
    await expectAsync(service.toLoginResponse(session)).toBeRejectedWithError(TenantMismatchError);
  });

  it('rejects an account with no users row', async () => {
    userRow = null;
    await expectAsync(service.toLoginResponse(session)).toBeRejectedWithError(TenantMismatchError);
  });

  it('rejects any account while no tenant is active', async () => {
    activeTenantId = undefined;
    await expectAsync(service.toLoginResponse(session)).toBeRejectedWithError(TenantMismatchError);
  });

  it('treats a stored session of another tenant as signed out and signs it out', async () => {
    userRow = { tenant_id: 't2' };
    expect(await service.load()).toBeNull();
    expect(supabaseSpy.signOut).toHaveBeenCalledTimes(1);
  });

  it('keeps a stored session of the active tenant', async () => {
    const login = await service.load();
    expect(login.email).toBe('a@example.com');
    expect(supabaseSpy.signOut).not.toHaveBeenCalled();
  });
});
