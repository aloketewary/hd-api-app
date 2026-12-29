import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService, Profile } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { ProfileComponent } from './profile.component';

describe('ProfileComponent', () => {
  let authSpy: jasmine.SpyObj<AuthService> & { profile: ReturnType<typeof signal<Profile | null>> };
  let notifierSpy: jasmine.SpyObj<Notifier>;
  const profile: Profile = { id: 'u1', email: 'a@example.com', fullName: 'Asha', roleId: 'r1', roleName: 'Admin', tenantId: 't1', permissions: [] };

  function create(): ProfileComponent {
    return TestBed.runInInjectionContext(() => new ProfileComponent());
  }

  beforeEach(() => {
    authSpy = Object.assign(jasmine.createSpyObj<AuthService>('AuthService', ['updateFullName', 'changePassword']), { profile: signal<Profile | null>(profile) });
    authSpy.updateFullName.and.resolveTo();
    authSpy.changePassword.and.resolveTo();
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: authSpy },
        { provide: Notifier, useValue: notifierSpy },
        { provide: TenantService, useValue: { current: signal({ id: 't1', slug: 'nandi', name: 'Nandi', theme: {} }) } }
      ]
    });
  });

  it('starts with the saved name and nothing to save', () => {
    const component = create();
    expect(component.nameForm.value.fullName).toBe('Asha');
    expect(component.nameChanged).toBeFalse();
  });

  it('saves a trimmed name and confirms', async () => {
    const component = create();
    component.nameForm.patchValue({ fullName: '  Asha Rao ' });
    expect(component.nameChanged).toBeTrue();
    await component.saveName();
    expect(authSpy.updateFullName).toHaveBeenCalledOnceWith('Asha Rao');
    expect(notifierSpy.info).toHaveBeenCalled();
  });

  it('refuses a blank name without calling the server', async () => {
    const component = create();
    component.nameForm.patchValue({ fullName: '   ' });
    await component.saveName();
    expect(authSpy.updateFullName).not.toHaveBeenCalled();
    expect(component.nameFieldError()).toBe('This field is required.');
  });

  it('shows the error when the name cannot be saved', async () => {
    authSpy.updateFullName.and.rejectWith(new Error('Your account is not active.'));
    spyOn(console, 'error');
    const component = create();
    component.nameForm.patchValue({ fullName: 'New' });
    await component.saveName();
    expect(component.nameError).toBe('Your account is not active.');
  });

  it('does not change the password when the confirmation differs or the password is short', async () => {
    const component = create();
    component.passwordForm.patchValue({ currentPassword: 'old-password', newPassword: 'new-password', confirmPassword: 'other-password' });
    await component.savePassword();
    expect(component.passwordFieldError('confirmPassword')).toBe('Passwords do not match.');
    component.passwordForm.patchValue({ newPassword: 'short', confirmPassword: 'short' });
    await component.savePassword();
    expect(component.passwordFieldError('newPassword')).toBe('Password must be at least 8 characters.');
    expect(authSpy.changePassword).not.toHaveBeenCalled();
  });

  it('changes the password, then clears the form', async () => {
    const component = create();
    component.passwordForm.patchValue({ currentPassword: 'old-password', newPassword: 'new-password', confirmPassword: 'new-password' });
    await component.savePassword();
    expect(authSpy.changePassword).toHaveBeenCalledOnceWith('old-password', 'new-password');
    expect(component.passwordForm.value.newPassword).toBe('');
    expect(notifierSpy.info).toHaveBeenCalled();
  });

  it('shows why the password change failed and keeps what was typed', async () => {
    authSpy.changePassword.and.rejectWith(new Error('Your current password is not right.'));
    spyOn(console, 'error');
    const component = create();
    component.passwordForm.patchValue({ currentPassword: 'wrong', newPassword: 'new-password', confirmPassword: 'new-password' });
    await component.savePassword();
    expect(component.passwordError).toBe('Your current password is not right.');
    expect(component.passwordForm.value.newPassword).toBe('new-password');
  });
});
