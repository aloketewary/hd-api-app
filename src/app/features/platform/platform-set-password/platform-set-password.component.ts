import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { SupabaseService } from '../../../core/supabase.service';
import { UI } from '../../../core/ui';
import { PASSWORD_MIN_LENGTH, matchingPasswords, trimmedEmail } from '../../../core/validators';
import { AuthFeature, AuthLayoutComponent } from '../../../shared/auth-layout/auth-layout.component';
import { SetPasswordState } from '../../tenant/set-password/set-password.component';
import { PlatformService } from '../platform.service';

/**
 * Where a platform admin lands from an emailed link, either an invitation or a forgotten-password link.
 * Supabase puts a session in the URL. Step 1 confirms the email, step 2 chooses a password before entering the dashboard.
 * When there is no session the link is expired or already used, and the person can ask for a new one.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-set-password',
  templateUrl: './platform-set-password.component.html',
  imports: [ReactiveFormsModule, RouterLink, AuthLayoutComponent, ...UI]
})
export class PlatformSetPasswordComponent implements OnInit {
  readonly features: AuthFeature[] = [
    { icon: 'lock', title: 'Your own password', text: 'Only you know it. Nobody can read it later.' },
    { icon: 'shield', title: 'Platform access', text: 'Your super admin chose what you can do.' }
  ];
  state: SetPasswordState = 'checking';
  /** The email the link confirmed. */
  email = '';
  form: UntypedFormGroup;
  readonly resendForm: UntypedFormGroup;
  resending = false;
  resendSubmitted = false;
  resendError: string | null = null;
  hidePassword = true;
  busy = false;
  submitted = false;
  errorMessage: string | null = null;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private supabase: SupabaseService,
    private platform: PlatformService,
    private router: Router
  ) {
    this.form = this.formBuilder.group({
      password: ['', [Validators.required, Validators.minLength(PASSWORD_MIN_LENGTH)]],
      confirmPassword: ['', [Validators.required]]
    }, { validators: matchingPasswords('password', 'confirmPassword') });
    this.resendForm = this.formBuilder.group({ email: ['', [Validators.required, trimmedEmail]] });
  }

  async ngOnInit(): Promise<void> {
    try {
      // getSession waits for the client to read the session out of the link.
      const { data } = await this.supabase.getSession();
      this.email = data.session?.user.email ?? '';
      this.state = data.session ? 'verified' : 'expired';
    } catch (error) {
      console.error('Could not read the invitation session.', error);
      this.state = 'expired';
    }
  }

  /** Step 1 to step 2. */
  continueToPassword(): void {
    this.state = 'form';
  }

  resendFieldError(): string | null {
    const control = this.resendForm.controls['email'];
    if (!control.touched && !this.resendSubmitted) {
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

  /** Back to the form after a mistyped address. */
  tryAnotherEmail(): void {
    this.state = 'expired';
    this.resendError = null;
  }

  async sendNewLink(): Promise<void> {
    if (this.resending) {
      return;
    }
    this.resendSubmitted = true;
    this.resendError = null;
    if (this.resendForm.invalid) {
      this.resendForm.markAllAsTouched();
      return;
    }
    this.resending = true;
    try {
      const email = String(this.resendForm.value.email).trim();
      await this.platform.sendPasswordLink(email);
      this.email = email;
      this.state = 'sent';
    } catch (error) {
      this.resendError = (error as { message?: string })?.message || 'The email could not be sent. Try again.';
    } finally {
      this.resending = false;
    }
  }

  fieldError(name: 'password' | 'confirmPassword'): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('minlength')) {
      return 'Password must be at least 8 characters.';
    }
    if (name === 'confirmPassword' && this.form.hasError('mismatch')) {
      return 'Passwords do not match.';
    }
    return null;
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
      const { error } = await this.supabase.updatePassword(this.form.value.password);
      if (error) {
        throw error;
      }
      await this.router.navigate(['/platform/dashboard']);
    } catch (error) {
      console.error('Setting the password failed.', error);
      this.errorMessage = (error as { message?: string })?.message || 'The password could not be saved. Try again.';
    } finally {
      this.busy = false;
    }
  }
}
