import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { ForgotPasswordComponent } from './forgot-password.component';

describe('ForgotPasswordComponent', () => {
  let component: ForgotPasswordComponent;
  let authSpy: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['sendPasswordLink']);
    authSpy.sendPasswordLink.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: authSpy },
        { provide: TenantService, useValue: { current: signal({ id: 't1', slug: 'nandi', name: 'Nandi', theme: {} }), link: (p: string) => `/nandi${p}` } }
      ]
    });
    component = TestBed.runInInjectionContext(() => new ForgotPasswordComponent());
  });

  it('asks for an email before sending', async () => {
    await component.onSubmit();
    expect(authSpy.sendPasswordLink).not.toHaveBeenCalled();
    expect(component.fieldError()).toBe('This field is required.');
  });

  it('rejects a malformed email', async () => {
    component.form.setValue({ email: 'not-an-email' });
    await component.onSubmit();
    expect(authSpy.sendPasswordLink).not.toHaveBeenCalled();
    expect(component.fieldError()).toBe('Enter a valid email address.');
  });

  it('sends the trimmed email and shows the confirmation', async () => {
    component.form.setValue({ email: '  owner@example.com ' });
    await component.onSubmit();
    expect(authSpy.sendPasswordLink).toHaveBeenCalledOnceWith('owner@example.com');
    expect(component.sentTo).toBe('owner@example.com');
    expect(component.busy).toBeFalse();
  });

  it('shows the reason when sending fails and stays on the form', async () => {
    authSpy.sendPasswordLink.and.rejectWith(new Error('Too many requests. Wait a minute and try again.'));
    component.form.setValue({ email: 'owner@example.com' });
    await component.onSubmit();
    expect(component.errorMessage).toBe('Too many requests. Wait a minute and try again.');
    expect(component.sentTo).toBeNull();
    expect(component.busy).toBeFalse();
  });

  it('returns to the form to try another address', async () => {
    component.form.setValue({ email: 'owner@example.com' });
    await component.onSubmit();
    component.tryAnother();
    expect(component.sentTo).toBeNull();
  });

  it('links back to this workspace\'s sign-in', () => {
    expect(component.loginLink).toBe('/nandi/auth/login');
  });
});
