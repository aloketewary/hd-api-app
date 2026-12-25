import { FormBuilder } from '@angular/forms';
import { Router } from '@angular/router';
import { environment } from 'src/environments/environment';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { SetupService } from '../../service/setup.service';
import { SetupWizardComponent } from './setup-wizard.component';

describe('SetupWizardComponent', () => {
  let component: SetupWizardComponent;
  let setup: jasmine.SpyObj<SetupService>;
  let supabase: jasmine.SpyObj<SupabaseService>;
  let router: Router;
  let currentUrl: string;
  let resend: jasmine.Spy;

  beforeEach(() => {
    spyOn(console, 'error');
    setup = jasmine.createSpyObj<SetupService>('SetupService', [
      'beginSetup', 'signUpAdmin', 'signInAdmin', 'completeSetup', 'markCompleted'
    ]);
    setup.beginSetup.and.returnValue(Promise.resolve());
    setup.signUpAdmin.and.returnValue(Promise.resolve({ needsConfirmation: true, alreadyRegistered: false }));
    setup.signInAdmin.and.returnValue(Promise.resolve());
    setup.completeSetup.and.returnValue(Promise.resolve());

    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['getSession', 'signOut']);
    supabase.getSession.and.returnValue(Promise.resolve({ data: { session: null }, error: null } as any));
    supabase.signOut.and.returnValue(Promise.resolve({ error: null } as any));
    resend = jasmine.createSpy('resend').and.returnValue(Promise.resolve({ error: null }));
    Object.defineProperty(supabase, 'auth', { get: () => ({ resend }) });

    currentUrl = '/setup';
    router = {
      get url() { return currentUrl; },
      navigate: jasmine.createSpy('navigate').and.returnValue(Promise.resolve(true))
    } as unknown as Router;
    component = new SetupWizardComponent(new FormBuilder(), setup, supabase, router);
  });

  function fillSetupForm(): void {
    component.setupForm.setValue({
      setupCode: 'one-time-code',
      companyName: 'HardwareDash',
      adminFullName: 'Admin User',
      adminEmail: 'admin@example.com',
      password: 'secure-pass-123',
      confirmPassword: 'secure-pass-123'
    });
    component.currentStepIndex = 2;
  }

  it('validates only the current step before moving forward', () => {
    component.nextStep();

    expect(component.currentStepIndex).toBe(0);
    expect(component.setupForm.controls.setupCode.touched).toBeTrue();
    expect(component.setupForm.controls.companyName.touched).toBeFalse();

    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();

    expect(component.currentStepIndex).toBe(1);
    expect(component.isStepCompleted(0)).toBeTrue();
  });

  it('allows returning to completed steps but blocks navigation ahead', () => {
    component.goToStep(1);
    component.goToStep(2);
    expect(component.currentStepIndex).toBe(0);

    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.goToStep(0);

    expect(component.currentStepIndex).toBe(0);
    expect(component.canNavigateToStep(1)).toBeFalse();
    component.goToStep(1);
    expect(component.currentStepIndex).toBe(0);
  });

  it('keeps progression on the current step when that step is invalid', () => {
    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.nextStep();

    expect(component.currentStepIndex).toBe(1);
    expect(component.setupForm.controls.companyName.touched).toBeTrue();
    expect(component.setupForm.controls.adminFullName.touched).toBeFalse();
  });

  it('clears completed stages when an earlier value changes and requires each stage again', () => {
    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.setupForm.controls.companyName.setValue('HardwareDash');
    component.nextStep();

    expect(component.currentStepIndex).toBe(2);
    expect(component.isStepCompleted(0)).toBeTrue();
    expect(component.isStepCompleted(1)).toBeTrue();

    component.goToStep(0);
    component.setupForm.controls.setupCode.setValue('');

    expect(component.isStepCompleted(0)).toBeFalse();
    expect(component.isStepCompleted(1)).toBeFalse();
    expect(component.canNavigateToStep(1)).toBeFalse();

    component.nextStep();
    component.goToStep(1);
    expect(component.currentStepIndex).toBe(0);

    component.setupForm.controls.setupCode.setValue('replacement-code');
    component.nextStep();
    expect(component.currentStepIndex).toBe(1);
    expect(component.canNavigateToStep(2)).toBeFalse();

    component.setupForm.controls.companyName.setValue('');
    component.nextStep();
    component.goToStep(2);
    expect(component.currentStepIndex).toBe(1);

    component.setupForm.controls.companyName.setValue('HardwareDash');
    component.nextStep();
    expect(component.currentStepIndex).toBe(2);
  });

  it('runs full validation and returns to the first invalid step before submission', async () => {
    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.setupForm.controls.companyName.setValue('HardwareDash');
    component.nextStep();
    component.setupForm.controls.companyName.setValue('');

    await component.onSubmit();

    expect(component.currentStepIndex).toBe(1);
    expect(component.setupForm.controls.companyName.touched).toBeTrue();
    expect(setup.beginSetup).not.toHaveBeenCalled();
    expect(setup.signUpAdmin).not.toHaveBeenCalled();
  });

  it('clears busy state and keeps form values when signup rejects', async () => {
    setup.signUpAdmin.and.returnValue(Promise.reject(new Error('Auth service unavailable')));
    fillSetupForm();

    await component.onSubmit();

    expect(component.state).toBe('form');
    expect(component.errorMessage).toBe('Auth service unavailable');
    expect(component.setupForm.value.adminEmail).toBe('admin@example.com');
    expect(component.busy).toBeFalse();
  });

  it('shows confirmation instructions after a new account signup and clears busy state', async () => {
    fillSetupForm();

    await component.onSubmit();

    expect(setup.beginSetup).toHaveBeenCalledOnceWith({
      setupCode: 'one-time-code',
      companyName: 'HardwareDash',
      adminFullName: 'Admin User',
      adminEmail: 'admin@example.com'
    });
    expect(setup.signUpAdmin).toHaveBeenCalledOnceWith('admin@example.com', 'secure-pass-123');
    expect(component.state).toBe('confirm-email');
    expect(setup.completeSetup).not.toHaveBeenCalled();
    expect(component.busy).toBeFalse();
    expect(component.setupForm.value.adminEmail).toBe('admin@example.com');
  });

  it('offers sign-in for an already-registered email without making a duplicate account', async () => {
    setup.signUpAdmin.and.returnValue(Promise.resolve({ needsConfirmation: false, alreadyRegistered: true }));
    fillSetupForm();

    await component.onSubmit();

    expect(component.state).toBe('sign-in');
    expect(component.signInForm.value.email).toBe('admin@example.com');
    expect(component.signInNotice).toContain('already has an account');
    expect(setup.signUpAdmin).toHaveBeenCalledTimes(1);
    expect(setup.completeSetup).not.toHaveBeenCalled();
    expect(component.busy).toBeFalse();
  });

  it('completes setup for an existing confirmation session, signs out, and routes to login', async () => {
    supabase.getSession.and.returnValue(Promise.resolve({
      data: { session: { user: { email: 'admin@example.com' } } }, error: null
    } as any));

    await component.resumeSetup();

    expect(setup.completeSetup).toHaveBeenCalledTimes(1);
    expect(setup.markCompleted).toHaveBeenCalledTimes(1);
    expect(supabase.signOut).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/auth/login']);
    expect(component.state).toBe('finishing');
    expect(component.busy).toBeFalse();
  });

  it('shows sign-in after a confirmation callback arrives without a session', async () => {
    currentUrl = '/setup#access_token=confirmation-callback';

    await component.resumeSetup();

    expect(component.state).toBe('sign-in');
    expect(component.busy).toBeFalse();
    expect(setup.completeSetup).not.toHaveBeenCalled();
  });

  it('shows sign-in and resend action for an expired confirmation callback', async () => {
    currentUrl = '/setup#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=';

    await component.resumeSetup();

    expect(component.state).toBe('sign-in');
    expect(component.confirmationExpired).toBeTrue();
    expect(component.busy).toBeFalse();

    component.signInForm.controls.email.setValue('admin@example.com');
    await component.resendConfirmation();

    expect(resend).toHaveBeenCalledOnceWith({
      type: 'signup',
      email: 'admin@example.com',
      options: { emailRedirectTo: `${environment.APP_BASE_URL}/setup` }
    });
    expect(component.resendMessage).toBe('A new confirmation link was sent to admin@example.com.');
    expect(component.confirmationExpired).toBeFalse();
    expect(component.busy).toBeFalse();
  });

  it('keeps the resend option available after a resend error', async () => {
    resend.and.returnValue(Promise.resolve({ error: new Error('Email rate limit exceeded') }));
    component.state = 'sign-in';
    component.confirmationExpired = true;
    component.signInForm.controls.email.setValue('admin@example.com');

    await component.resendConfirmation();

    expect(component.errorMessage).toBe('Email rate limit exceeded');
    expect(component.confirmationExpired).toBeTrue();
    expect(component.signInForm.controls.email.value).toBe('admin@example.com');
    expect(component.busy).toBeFalse();
  });

  it('shows a retryable session error and clears busy state', async () => {
    supabase.getSession.and.returnValue(Promise.resolve({
      data: { session: null }, error: new Error('Session unavailable')
    } as any));

    await component.resumeSetup();

    expect(component.state).toBe('error');
    expect(component.errorAction).toBe('check-session');
    expect(component.errorMessage).toBe('Session unavailable');
    expect(component.busy).toBeFalse();
  });

  it('signs in across browsers and completes setup', async () => {
    component.state = 'sign-in';
    component.signInForm.setValue({ email: 'admin@example.com', password: 'secure-pass-123' });

    await component.onSignInSubmit();

    expect(setup.signInAdmin).toHaveBeenCalledOnceWith('admin@example.com', 'secure-pass-123');
    expect(setup.completeSetup).toHaveBeenCalledTimes(1);
    expect(supabase.signOut).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/auth/login']);
    expect(component.busy).toBeFalse();
  });

  it('preserves sign-in values and allows retry after an authentication error', async () => {
    setup.signInAdmin.and.returnValue(Promise.reject(new Error('Invalid login credentials')));
    component.state = 'sign-in';
    component.signInForm.setValue({ email: 'admin@example.com', password: 'secure-pass-123' });

    await component.onSignInSubmit();

    expect(component.state).toBe('sign-in');
    expect(component.errorMessage).toBe('Invalid login credentials');
    expect(component.signInForm.value.email).toBe('admin@example.com');
    expect(component.signInForm.value.password).toBe('secure-pass-123');
    expect(component.busy).toBeFalse();
    expect(setup.completeSetup).not.toHaveBeenCalled();
  });

  it('clears busy state and preserves setup input after begin-setup rejection', async () => {
    setup.beginSetup.and.returnValue(Promise.reject(new Error('Invalid setup code')));
    fillSetupForm();

    await component.onSubmit();

    expect(component.errorMessage).toBe('The Setup Code is incorrect.');
    expect(component.setupForm.value.setupCode).toBe('one-time-code');
    expect(component.state).toBe('form');
    expect(component.busy).toBeFalse();
    expect(setup.signUpAdmin).not.toHaveBeenCalled();
  });

  it('offers retry when completion fails and does not lose entered setup data', async () => {
    setup.completeSetup.and.returnValues(Promise.reject(new Error('Temporary completion error')), Promise.resolve());
    fillSetupForm();
    component.state = 'sign-in';
    component.signInForm.setValue({ email: 'admin@example.com', password: 'secure-pass-123' });

    await component.onSignInSubmit();

    expect(component.state).toBe('error');
    expect(component.errorMessage).toBe('Temporary completion error');
    expect(component.errorAction).toBe('complete');
    expect(component.setupForm.value.adminEmail).toBe('admin@example.com');
    expect(component.busy).toBeFalse();

    await component.retryError();

    expect(setup.completeSetup).toHaveBeenCalledTimes(2);
    expect(supabase.signOut).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/auth/login']);
    expect(component.busy).toBeFalse();
  });

  it('retries sign-out without repeating completed database setup', async () => {
    supabase.signOut.and.returnValues(
      Promise.resolve({ error: new Error('Sign-out unavailable') } as any),
      Promise.resolve({ error: null } as any)
    );
    component.state = 'sign-in';
    component.signInForm.setValue({ email: 'admin@example.com', password: 'secure-pass-123' });

    await component.onSignInSubmit();

    expect(component.state).toBe('error');
    expect(component.errorAction).toBe('sign-out');
    expect(setup.completeSetup).toHaveBeenCalledTimes(1);
    expect(component.busy).toBeFalse();

    await component.retryError();

    expect(setup.completeSetup).toHaveBeenCalledTimes(1);
    expect(supabase.signOut).toHaveBeenCalledTimes(2);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/auth/login']);
    expect(component.busy).toBeFalse();
  });
});
