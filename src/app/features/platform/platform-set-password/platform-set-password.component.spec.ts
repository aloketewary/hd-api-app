import { TestBed } from '@angular/core/testing';
import { UntypedFormBuilder } from '@angular/forms';
import { Router } from '@angular/router';
import { SupabaseService } from '../../../core/supabase.service';
import { PlatformService } from '../platform.service';
import { PlatformSetPasswordComponent } from './platform-set-password.component';

describe('PlatformSetPasswordComponent', () => {
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let platformSpy: jasmine.SpyObj<PlatformService>;
  let routerSpy: jasmine.SpyObj<Router>;

  function create(session: unknown): PlatformSetPasswordComponent {
    supabaseSpy.getSession.and.resolveTo({ data: { session }, error: null } as any);
    return new PlatformSetPasswordComponent(TestBed.inject(UntypedFormBuilder), supabaseSpy, platformSpy, routerSpy);
  }

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['getSession', 'updatePassword']);
    supabaseSpy.updatePassword.and.resolveTo({ data: {}, error: null } as any);
    platformSpy = jasmine.createSpyObj<PlatformService>('PlatformService', ['sendPasswordLink']);
    platformSpy.sendPasswordLink.and.resolveTo();
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);
    routerSpy.navigate.and.resolveTo(true);
  });

  it('verifies the email first, then moves to the password step', async () => {
    const component = create({ user: { email: 'admin@example.com' } });
    expect(component.state).toBe('checking');
    await component.ngOnInit();
    expect(component.state).toBe('verified');
    expect(component.email).toBe('admin@example.com');
    component.continueToPassword();
    expect(component.state).toBe('form');
  });

  it('offers a new link when there is no session', async () => {
    const component = create(null);
    await component.ngOnInit();
    expect(component.state).toBe('expired');
  });

  it('sends a new link to the typed email and shows the confirmation', async () => {
    const component = create(null);
    await component.ngOnInit();
    component.resendForm.setValue({ email: ' admin@example.com ' });
    await component.sendNewLink();
    expect(platformSpy.sendPasswordLink).toHaveBeenCalledOnceWith('admin@example.com');
    expect(component.state).toBe('sent');
  });

  it('keeps the form and shows the reason when sending fails', async () => {
    platformSpy.sendPasswordLink.and.rejectWith(new Error('Too many requests. Wait a minute and try again.'));
    const component = create(null);
    await component.ngOnInit();
    component.resendForm.setValue({ email: 'admin@example.com' });
    await component.sendNewLink();
    expect(component.state).toBe('expired');
    expect(component.resendError).toBe('Too many requests. Wait a minute and try again.');
  });

  it('saves the password and enters the dashboard', async () => {
    const component = create({ user: { email: 'admin@example.com' } });
    await component.ngOnInit();
    component.continueToPassword();
    component.form.setValue({ password: 'long-enough-1', confirmPassword: 'long-enough-1' });
    await component.onSubmit();
    expect(supabaseSpy.updatePassword).toHaveBeenCalledOnceWith('long-enough-1');
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/platform/dashboard']);
  });
});
