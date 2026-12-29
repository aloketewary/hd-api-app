import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AbstractControl, FormsModule, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, ValidationErrors, Validators } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { avatarHue, initials } from '../../platform/platform-stats';

/** The new password and its confirmation must match. An empty confirmation is the required validator's job. */
export function newPasswordsMatch(group: AbstractControl): ValidationErrors | null {
  const confirm = group.get('confirmPassword')?.value;
  if (!confirm) {
    return null;
  }
  return group.get('newPassword')?.value === confirm ? null : { mismatch: true };
}

/**
 * The signed-in person's own page: who they are, rename themselves, change their password.
 * Role and email are read-only here, because a workspace admin manages them.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-profile',
  templateUrl: './profile.component.html',
  styleUrls: ['./profile.component.scss'],
  imports: [FormsModule, ReactiveFormsModule, PlatformPageHeaderComponent, ...UI]
})
export class ProfileComponent {
  readonly auth = inject(AuthService);
  private readonly tenants = inject(TenantService);
  private readonly notifier = inject(Notifier);
  private readonly formBuilder = inject(UntypedFormBuilder);

  readonly initials = initials;
  readonly hue = avatarHue;
  readonly workspace = computed(() => {
    const tenant = this.tenants.current();
    return tenant?.theme.appName || tenant?.name || 'HardwareDash';
  });

  readonly nameForm: UntypedFormGroup = this.formBuilder.group({
    fullName: [this.auth.profile()?.fullName ?? '', [Validators.required, Validators.maxLength(200)]]
  });
  readonly passwordForm: UntypedFormGroup = this.formBuilder.group({
    currentPassword: ['', [Validators.required]],
    newPassword: ['', [Validators.required, Validators.minLength(8)]],
    confirmPassword: ['', [Validators.required]]
  }, { validators: newPasswordsMatch });

  savingName = false;
  nameSubmitted = false;
  nameError: string | null = null;
  savingPassword = false;
  passwordSubmitted = false;
  passwordError: string | null = null;
  showPasswords = false;

  /** True once the field differs from the saved name, so Save stays quiet until there is something to save. */
  get nameChanged(): boolean {
    return String(this.nameForm.value.fullName).trim() !== this.auth.profile()?.fullName;
  }

  nameFieldError(): string | null {
    const control = this.nameForm.controls['fullName'];
    if (!control.touched && !this.nameSubmitted) {
      return null;
    }
    if (String(control.value).trim() === '') {
      return 'This field is required.';
    }
    return control.hasError('maxlength') ? 'Use 200 characters at most.' : null;
  }

  passwordFieldError(name: 'currentPassword' | 'newPassword' | 'confirmPassword'): string | null {
    const control = this.passwordForm.controls[name];
    if (!control.touched && !this.passwordSubmitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('minlength')) {
      return 'Password must be at least 8 characters.';
    }
    if (name === 'confirmPassword' && this.passwordForm.hasError('mismatch')) {
      return 'Passwords do not match.';
    }
    return null;
  }

  async saveName(): Promise<void> {
    if (this.savingName) {
      return;
    }
    this.nameSubmitted = true;
    this.nameError = null;
    const fullName = String(this.nameForm.value.fullName).trim();
    if (this.nameForm.invalid || fullName === '') {
      this.nameForm.markAllAsTouched();
      return;
    }
    this.savingName = true;
    try {
      await this.auth.updateFullName(fullName);
      this.nameForm.patchValue({ fullName });
      this.nameSubmitted = false;
      this.notifier.info('Your name is saved.');
    } catch (error) {
      console.error('Saving the name failed.', error);
      this.nameError = (error as { message?: string })?.message || 'Your name could not be saved. Try again.';
    } finally {
      this.savingName = false;
    }
  }

  async savePassword(): Promise<void> {
    if (this.savingPassword) {
      return;
    }
    this.passwordSubmitted = true;
    this.passwordError = null;
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    this.savingPassword = true;
    try {
      const { currentPassword, newPassword } = this.passwordForm.value;
      await this.auth.changePassword(currentPassword, newPassword);
      this.passwordForm.reset({ currentPassword: '', newPassword: '', confirmPassword: '' });
      this.passwordSubmitted = false;
      this.notifier.info('Your password is changed.');
    } catch (error) {
      console.error('Changing the password failed.', error);
      this.passwordError = (error as { message?: string })?.message || 'The password could not be changed. Try again.';
    } finally {
      this.savingPassword = false;
    }
  }
}
