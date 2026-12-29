import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UI } from '../../../core/ui';
import { trimmedEmail } from '../../../core/validators';
import { AuthFeature, AuthLayoutComponent, focusFirstInvalid } from '../../../shared/auth-layout/auth-layout.component';
import { PlatformService } from '../platform.service';

/**
 * Asks for the email of a platform admin and mails a link to choose a new password.
 * The confirmation never says whether the email belongs to an account.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-forgot-password',
  templateUrl: './platform-forgot-password.component.html',
  imports: [ReactiveFormsModule, RouterLink, AuthLayoutComponent, ...UI]
})
export class PlatformForgotPasswordComponent {
  readonly features: AuthFeature[] = [
    { icon: 'envelope', title: 'We email you a link', text: 'It works once and expires after a while.' },
    { icon: 'lock', title: 'Choose a new password', text: 'At least 8 characters.' },
    { icon: 'shield', title: 'Back to the platform', text: 'Sign in with the new password.' }
  ];
  readonly form: UntypedFormGroup;
  busy = false;
  submitted = false;
  /** The address the link went to, once sent. */
  sentTo: string | null = null;
  errorMessage: string | null = null;

  constructor(formBuilder: UntypedFormBuilder, private platform: PlatformService) {
    this.form = formBuilder.group({ email: ['', [Validators.required, trimmedEmail]] });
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
      focusFirstInvalid();
      return;
    }
    this.busy = true;
    try {
      const email = String(this.form.value.email).trim();
      await this.platform.sendPasswordLink(email);
      this.sentTo = email;
    } catch (error) {
      this.errorMessage = (error as { message?: string })?.message || 'The email could not be sent. Try again.';
    } finally {
      this.busy = false;
    }
  }
}
