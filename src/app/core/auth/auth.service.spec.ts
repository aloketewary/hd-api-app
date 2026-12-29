import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Session } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase.service';
import { Tenant } from '../tenant/tenant.model';
import { TenantService } from '../tenant/tenant.service';
import { AuthService, TenantMismatchError } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let activeTenant: ReturnType<typeof signal<Tenant | null>>;
  let userRow: Record<string, unknown> | null;
  const session = { access_token: 'tok', user: { id: 'u1' } } as unknown as Session;
  const row = { id: 'u1', email: 'a@example.com', fullName: 'Asha', roleId: 'r1', roleName: 'Admin', tenantId: 't1', permissions: ['users.manage', 'products.view'] };

  beforeEach(() => {
    activeTenant = signal<Tenant | null>({ id: 't1', slug: 'nandi', name: 'Nandi', status: 'active', theme: {}, preferences: {} });
    userRow = row;
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc', 'getSession', 'signIn', 'signOut', 'onAuthStateChange', 'sendPasswordReset', 'updatePassword']);
    supabaseSpy.rpc.and.callFake((() => Promise.resolve({ data: userRow, error: null })) as any);
    supabaseSpy.getSession.and.resolveTo({ data: { session }, error: null } as any);
    supabaseSpy.signIn.and.resolveTo({ data: { user: { id: 'u1' } }, error: null } as any);
    supabaseSpy.signOut.and.resolveTo({ error: null } as any);
    supabaseSpy.sendPasswordReset.and.resolveTo({ data: {}, error: null } as any);
    supabaseSpy.updatePassword.and.resolveTo({ data: {}, error: null } as any);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: supabaseSpy },
        { provide: TenantService, useValue: { current: activeTenant } },
      ]
    });
    service = TestBed.inject(AuthService);
  });

  it('loads the profile of a member of the active tenant', async () => {
    const profile = await service.load();
    expect(profile).toEqual({ id: 'u1', email: 'a@example.com', fullName: 'Asha', roleId: 'r1', roleName: 'Admin', tenantId: 't1', permissions: ['users.manage', 'products.view'] });
    expect(service.can('users.manage')).toBeTrue();
  });

  it('allows only the permissions of the role', async () => {
    await service.load();
    expect(service.can('products.view')).toBeTrue();
    expect(service.can('roles.manage')).toBeFalse();
  });

  it('holds no permissions before sign-in', () => {
    expect(service.can('products.view')).toBeFalse();
  });

  it('returns null without a session', async () => {
    supabaseSpy.getSession.and.resolveTo({ data: { session: null }, error: null } as any);
    expect(await service.load()).toBeNull();
  });

  it('treats a stored session of another tenant as signed out, and signs it out', async () => {
    userRow = { ...row, tenantId: 't2' };
    expect(await service.load()).toBeNull();
    expect(supabaseSpy.signOut).toHaveBeenCalledTimes(1);
  });

  it('treats a profile that belongs to somebody else as signed out', async () => {
    userRow = { ...row, id: 'someone-else' };
    expect(await service.load()).toBeNull();
  });

  it('treats an account with no profile (disabled, unknown or in a suspended workspace) as signed out', async () => {
    userRow = null;
    expect(await service.load()).toBeNull();
    expect(supabaseSpy.signOut).toHaveBeenCalledTimes(1);
  });

  it('rejects any account while no tenant is active', async () => {
    activeTenant.set(null);
    expect(await service.load()).toBeNull();
  });

  it('signs in a member and caches the profile', async () => {
    const profile = await service.signIn('a@example.com', 'pw');
    expect(profile.fullName).toBe('Asha');
    expect(await service.load()).toBe(profile);
    expect(supabaseSpy.getSession).not.toHaveBeenCalled();
  });

  it('signs a non-member out right after sign-in', async () => {
    userRow = { ...row, tenantId: 't2' };
    await expectAsync(service.signIn('a@example.com', 'pw')).toBeRejectedWithError(TenantMismatchError);
    expect(supabaseSpy.signOut).toHaveBeenCalledTimes(1);
  });

  it('passes on the Supabase error for wrong credentials', async () => {
    supabaseSpy.signIn.and.resolveTo({ data: null, error: new Error('Invalid login credentials') } as any);
    await expectAsync(service.signIn('a@example.com', 'bad')).toBeRejectedWithError('Invalid login credentials');
    expect(supabaseSpy.signOut).not.toHaveBeenCalled();
  });
  describe('sendPasswordLink', () => {
    it('sends the link back to this workspace\'s set-password page', async () => {
      await service.sendPasswordLink('owner@example.com');
      expect(supabaseSpy.sendPasswordReset).toHaveBeenCalledOnceWith('owner@example.com', jasmine.stringMatching(/\/nandi\/setup\/set-password$/));
    });

    it('explains a rate limit', async () => {
      supabaseSpy.sendPasswordReset.and.resolveTo({ data: null, error: { status: 429, message: 'email rate limit exceeded' } } as any);
      await expectAsync(service.sendPasswordLink('owner@example.com')).toBeRejectedWithError('Too many requests. Wait a minute and try again.');
    });

    it('hides the technical reason of other failures', async () => {
      spyOn(console, 'error');
      supabaseSpy.sendPasswordReset.and.resolveTo({ data: null, error: { status: 500, message: 'smtp exploded' } } as any);
      await expectAsync(service.sendPasswordLink('owner@example.com')).toBeRejectedWithError('The email could not be sent. Try again.');
    });

    it('needs an active workspace', async () => {
      activeTenant.set(null);
      await expectAsync(service.sendPasswordLink('owner@example.com')).toBeRejected();
      expect(supabaseSpy.sendPasswordReset).not.toHaveBeenCalled();
    });
  });

  it('saves the own name through update_my_profile and updates the profile', async () => {
    await service.load();
    await service.updateFullName('  Asha Rao ');
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('update_my_profile', { p_full_name: '  Asha Rao ' });
    expect(service.profile()?.fullName).toBe('Asha Rao');
  });
  it('keeps the old name when saving fails', async () => {
    await service.load();
    supabaseSpy.rpc.and.resolveTo({ data: null, error: new Error('Enter a name of 1 to 200 characters.') } as any);
    await expectAsync(service.updateFullName('')).toBeRejectedWithError('Enter a name of 1 to 200 characters.');
    expect(service.profile()?.fullName).toBe('Asha');
  });
  it('checks the current password before it sets the new one', async () => {
    await service.load();
    await service.changePassword('old-password', 'new-password');
    expect(supabaseSpy.signIn).toHaveBeenCalledWith('a@example.com', 'old-password');
    expect(supabaseSpy.updatePassword).toHaveBeenCalledWith('new-password');
  });
  it('refuses a wrong current password and leaves the password alone', async () => {
    await service.load();
    supabaseSpy.signIn.and.resolveTo({ data: {}, error: { status: 400, message: 'Invalid login credentials' } } as any);
    await expectAsync(service.changePassword('wrong', 'new-password')).toBeRejectedWithError('Your current password is not right.');
    expect(supabaseSpy.updatePassword).not.toHaveBeenCalled();
  });
});
