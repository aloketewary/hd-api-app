import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { changeErrorMessage, NOT_ALLOWED, UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let invoke: jasmine.Spy;

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['from']);
    invoke = jasmine.createSpy('invoke');
    Object.defineProperty(supabaseSpy, 'client', { get: () => ({ functions: { invoke } }) });
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabaseSpy }] });
    service = TestBed.inject(UsersService);
  });

  it('maps user rows', async () => {
    supabaseSpy.from.and.returnValue({
      select: () => ({ order: () => Promise.resolve({ data: [
        { id: 'u1', email: 'a@example.com', full_name: 'Asha', role_id: 'r1', enabled: true, created_at: '2026-01-01' }
      ], error: null }) })
    } as any);
    expect(await service.list()).toEqual([
      { id: 'u1', email: 'a@example.com', fullName: 'Asha', roleId: 'r1', enabled: true, createdAt: '2026-01-01' }
    ]);
  });

  it('maps roles, locked Admin first', async () => {
    supabaseSpy.from.and.returnValue({
      select: () => ({ order: () => ({ order: () => Promise.resolve({ data: [
        { id: 'r1', name: 'Admin', description: 'Full access.', is_system: true }
      ], error: null }) }) })
    } as any);
    expect(await service.roles()).toEqual([{ id: 'r1', name: 'Admin', description: 'Full access.', isSystem: true }]);
  });

  it('sends the create request to the create-user function', async () => {
    invoke.and.resolveTo({ data: {}, error: null });
    const request = { email: 'k@example.com', fullName: 'Kiran', roleId: 'r2' };
    await service.create(request);
    expect(invoke).toHaveBeenCalledOnceWith('create-user', { body: request });
  });

  it('shows the message the function sent', async () => {
    const context = new Response(JSON.stringify({ error: 'You can only give a role that has no more access than your own.' }), { status: 400 });
    invoke.and.resolveTo({ data: null, error: { context } });
    await expectAsync(service.create({ email: 'k@example.com', fullName: 'Kiran', roleId: 'r2' }))
      .toBeRejectedWithError('You can only give a role that has no more access than your own.');
  });

  it('updates a role and a status for one user', async () => {
    const select = jasmine.createSpy('select').and.resolveTo({ data: [{ id: 'u1' }], error: null });
    const eq = jasmine.createSpy('eq').and.returnValue({ select });
    const update = jasmine.createSpy('update').and.returnValue({ eq });
    supabaseSpy.from.and.returnValue({ update } as any);
    await service.setRole('u1', 'r2');
    expect(update).toHaveBeenCalledWith({ role_id: 'r2' });
    await service.setEnabled('u1', false);
    expect(update).toHaveBeenCalledWith({ enabled: false });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
  });

  it('reports a change that matched no row as not allowed', async () => {
    const select = jasmine.createSpy('select').and.resolveTo({ data: [], error: null });
    supabaseSpy.from.and.returnValue({ update: () => ({ eq: () => ({ select }) }) } as any);
    await expectAsync(service.setEnabled('u1', false)).toBeRejectedWithError(NOT_ALLOWED);
  });

  it('explains the common database refusals', () => {
    expect(changeErrorMessage(new Error('a workspace needs at least one enabled admin')))
      .toBe('Every workspace needs at least one enabled admin.');
    expect(changeErrorMessage(new Error(NOT_ALLOWED))).toContain('You cannot change this user.');
    expect(changeErrorMessage({ code: '42501', message: 'new row violates row-level security policy' }))
      .toBe('You can only give a role that has no more access than your own.');
    expect(changeErrorMessage(new Error('boom'))).toBe('The change could not be saved. Try again.');
  });
});
