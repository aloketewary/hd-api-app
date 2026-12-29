import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UntypedFormBuilder } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { SetPasswordComponent } from './set-password.component';

describe('SetPasswordComponent', () => {
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let authSpy: jasmine.SpyObj<AuthService>;
  let routerSpy: jasmine.SpyObj<Router>;

  function create(session: unknown): SetPasswordComponent {
    supabaseSpy.getSession.and.resolveTo({ data: { session }, error: null } as any);
    return TestBed.runInInjectionContext(() => new SetPasswordComponent(
      TestBed.inject(UntypedFormBuilder), supabaseSpy, TestBed.inject(TenantService), authSpy, routerSpy
    ));
  }

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['getSession', 'updatePassword']);
    supabaseSpy.updatePassword.and.resolveTo({ data: {}, error: null } as any);
    authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['sendPasswordLink']);
    authSpy.sendPasswordLink.and.resolveTo();
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    routerSpy.navigateByUrl.and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: TenantService, useValue: { current: signal({ id: 't1', slug: 'nandi', name: 'Nandi', theme: {} }), link: (p: string) => `/nandi${p}` } }
      ]
    });
  });

  it('starts by verifying the email, then moves to the password step', async () => {
    const component = create({ user: { email: 'owner@example.com' } });
    expect(component.state).toBe('checking');
    await component.ngOnInit();
    expect(component.state).toBe('verified');
    expect(component.email).toBe('owner@example.com');
    component.continueToPassword();
    expect(component.state).toBe('form');
  });

  it('offers a new link when there is no session', async () => {
    const component = create(null);
    await component.ngOnInit();
    expect(component.state).toBe('expired');
  });

  it('offers a new link when the session cannot be read', async () => {
    spyOn(console, 'error');
    const component = create(null);
    supabaseSpy.getSession.and.rejectWith(new Error('boom'));
    await component.ngOnInit();
    expect(component.state).toBe('expired');
  });

  it('sends a new link to the typed email and shows the confirmation', async () => {
    const component = create(null);
    await component.ngOnInit();
    component.resendForm.setValue({ email: ' owner@example.com ' });
    await component.sendNewLink();
    expect(authSpy.sendPasswordLink).toHaveBeenCalledOnceWith('owner@example.com');
    expect(component.state).toBe('sent');
    expect(component.email).toBe('owner@example.com');
  });

  it('does not send without a valid email', async () => {
    const component = create(null);
    await component.ngOnInit();
    await component.sendNewLink();
    expect(authSpy.sendPasswordLink).not.toHaveBeenCalled();
    expect(component.resendFieldError()).toBe('This field is required.');
    expect(component.state).toBe('expired');
  });

  it('keeps the form and shows the reason when sending fails', async () => {
    authSpy.sendPasswordLink.and.rejectWith(new Error('Too many requests. Wait a minute and try again.'));
    const component = create(null);
    await component.ngOnInit();
    component.resendForm.setValue({ email: 'owner@example.com' });
    await component.sendNewLink();
    expect(component.state).toBe('expired');
    expect(component.resendError).toBe('Too many requests. Wait a minute and try again.');
    expect(component.resending).toBeFalse();
  });

  it('saves the password and enters the workspace', async () => {
    const component = create({ user: { email: 'owner@example.com' } });
    await component.ngOnInit();
    component.continueToPassword();
    component.form.setValue({ password: 'long-enough-1', confirmPassword: 'long-enough-1' });
    await component.onSubmit();
    expect(supabaseSpy.updatePassword).toHaveBeenCalledOnceWith('long-enough-1');
    expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/nandi/home/dashboard');
  });
});
