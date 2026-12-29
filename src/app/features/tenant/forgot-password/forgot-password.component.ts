import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { trimmedEmail } from '../../../core/validators';
import { AuthFeature, AuthLayoutComponent } from '../../../shared/auth-layout/auth-layout.component';

/**
 * Asks for the email of an account and mails a link to choose a new password.
 * The confirmation never says whether the email belongs to an account.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.component.html',
  imports: [ReactiveFormsModule, RouterLink, AuthLayoutComponent, ...UI]
})
export class ForgotPasswordComponent {
  private readonly auth = inject(AuthService);
  private readonly tenants = inject(TenantService);

  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    email: ['', [Validators.required, trimmedEmail]]
  });
  readonly features: AuthFeature[] = [
    { icon: 'envelope', title: 'We email you a link', text: 'It works once and expires after a while.' },
    { icon: 'lock', title: 'Choose a new password', text: 'At least 8 characters.' },
    { icon: 'building', title: 'Back to your workspace', text: 'Sign in with the new password.' }
  ];
  busy = false;
  submitted = false;
  /** The address the link went to, once sent. */
  sentTo: string | null = null;
  errorMessage: string | null = null;

  get name(): string {
    return this.tenants.current()?.theme.appName || this.tenants.current()?.name || 'HardwareDash';
  }

  get logoUrl(): string | null {
    return this.tenants.current()?.theme.logoUrl ?? null;
  }

  get loginLink(): string {
    return this.tenants.link('/auth/login');
  }

  fieldError(): string | null {
    const control = this.form.controls['email'];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    return null;
  }

  /** Back to the form, for a mistyped address. */
  tryAnother(): void {
    this.sentTo = null;
    this.errorMessage = null;
  }

  async onSubmit(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.submitted = true;
    this.errorMessage = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy = true;
    try {
      const email = String(this.form.value.email).trim();
      await this.auth.sendPasswordLink(email);
      this.sentTo = email;
    } catch (error) {
      this.errorMessage = (error as { message?: string })?.message || 'The email could not be sent. Try again.';
    } finally {
      this.busy = false;
    }
  }
}
