import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../core/supabase.service';
import { functionErrorMessage } from '../../core/function-error';
import { PlatformService } from './platform.service';

describe('PlatformService', () => {
  let service: PlatformService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let invoke: jasmine.Spy;

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc', 'getSession', 'signIn', 'signOut', 'sendPasswordReset']);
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
    expect(await functionErrorMessage(new Error('boom'), 'fallback')).toBe('fallback');
    expect(await functionErrorMessage({ context: new Response('not json') }, 'fallback')).toBe('fallback');
  });

  it('maps plan and subscription rows, keeping an unlimited plan as null', async () => {
    supabaseSpy.rpc.and.callFake(((fn: string) => Promise.resolve({
      error: null,
      data: fn === 'platform_list_plans'
        ? [{ code: 'unlimited', name: 'Unlimited', max_users: null, is_active: true, subscriber_count: '2' }]
        : [{
          slug: 'acme', name: 'Acme', tenant_status: 'suspended', plan_code: 'trial', plan_name: 'Trial', max_users: 5,
          user_count: '3', status: 'surprise', trial_ends_at: null, current_period_end: null, notes: null, updated_at: 'x'
        }]
    })) as any);
    const plans = await service.listPlans();
    expect(plans).toEqual([{ code: 'unlimited', name: 'Unlimited', maxUsers: null, isActive: true, subscriberCount: 2 }]);
    const subs = await service.listSubscriptions();
    expect(subs[0].userCount).toBe(3);
    expect(subs[0].tenantStatus).toBe('suspended');
    expect(subs[0].status).toBe('trialing');
  });

  it('sends the subscription change as the database function arguments', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.setSubscription('acme', {
      planCode: 'standard', status: 'active', trialEndsAt: null, currentPeriodEnd: '2026-07-01T23:59:59.000Z', notes: 'paid'
    });
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('platform_set_subscription', {
      p_slug: 'acme', p_plan_code: 'standard', p_status: 'active', p_trial_ends_at: null,
      p_current_period_end: '2026-07-01T23:59:59.000Z', p_notes: 'paid'
    });
  });

  it('throws the database error when a subscription change fails', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: null, error: new Error('plan is retired') } as any);
    await expectAsync(service.setSubscription('acme', {
      planCode: 'x', status: 'active', trialEndsAt: null, currentPeriodEnd: null, notes: null
    })).toBeRejectedWithError('plan is retired');
  });

  it('maps platform admin rows', async () => {
    supabaseSpy.rpc.and.resolveTo({
      error: null,
      data: [{ user_id: 'u1', email: 'a@example.com', is_super: true, is_you: true, created_at: 'c', added_by_email: null, last_sign_in_at: null }]
    } as any);
    expect(await service.listAdmins()).toEqual([
      { userId: 'u1', email: 'a@example.com', isSuper: true, isYou: true, createdAt: 'c', addedByEmail: null, lastSignInAt: null }
    ]);
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('platform_list_admins');
  });

  it('sends admin changes as database function arguments', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: null, error: null } as any);
    await service.setAdminSuper('u2', true);
    await service.removeAdmin('u2');
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('platform_set_admin_super', { p_user_id: 'u2', p_super: true });
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('platform_remove_admin', { p_user_id: 'u2' });
  });

  it('adds an admin through the Edge Function and shows its message on failure', async () => {
    invoke.and.resolveTo({ data: {}, error: null });
    await service.createAdmin('new@example.com', false);
    expect(invoke).toHaveBeenCalledWith('create-platform-admin', { body: { email: 'new@example.com', isSuper: false } });
    const context = new Response(JSON.stringify({ error: 'That email already belongs to an account. Use another email.' }), { status: 409 });
    invoke.and.resolveTo({ data: null, error: { context } });
    await expectAsync(service.createAdmin('new@example.com', true)).toBeRejectedWithError('That email already belongs to an account. Use another email.');
  });
  describe('sendPasswordLink', () => {
    it('sends the link to the platform set-password page', async () => {
      supabaseSpy.sendPasswordReset.and.resolveTo({ data: {}, error: null } as any);
      await service.sendPasswordLink('admin@example.com');
      expect(supabaseSpy.sendPasswordReset).toHaveBeenCalledOnceWith('admin@example.com', jasmine.stringMatching(/\/platform\/set-password$/));
    });

    it('explains a rate limit', async () => {
      supabaseSpy.sendPasswordReset.and.resolveTo({ data: null, error: { status: 429, message: 'email rate limit exceeded' } } as any);
      await expectAsync(service.sendPasswordLink('admin@example.com')).toBeRejectedWithError('Too many requests. Wait a minute and try again.');
    });

    it('hides the technical reason of other failures', async () => {
      spyOn(console, 'error');
      supabaseSpy.sendPasswordReset.and.resolveTo({ data: null, error: { status: 500, message: 'smtp exploded' } } as any);
      await expectAsync(service.sendPasswordLink('admin@example.com')).toBeRejectedWithError('The email could not be sent. Try again.');
    });
  });
});
