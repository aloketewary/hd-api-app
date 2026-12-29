import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { AbstractControl, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { trimmedEmail } from '../../../core/validators';
import { AuthFeature, AuthLayoutComponent } from '../../../shared/auth-layout/auth-layout.component';

export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const confirm = group.get('confirmPassword')?.value;
  // An empty confirmation is reported by the required validator instead.
  if (!confirm) {
    return null;
  }
  return group.get('password')?.value === confirm ? null : { mismatch: true };
}

/** The steps of the emailed link: confirm the email, choose a password. A dead link offers a new one. */
export type SetPasswordState = 'checking' | 'verified' | 'form' | 'expired' | 'sent';

/**
 * Where a person lands from an emailed link, either an invitation or a forgotten-password link.
 * Supabase puts a session in the URL. Step 1 confirms the email, step 2 chooses a password before entering the workspace.
 * When there is no session the link is expired or already used, and the person can ask for a new one.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-set-password',
  templateUrl: './set-password.component.html',
  imports: [ReactiveFormsModule, RouterLink, AuthLayoutComponent, ...UI]
})
export class SetPasswordComponent implements OnInit {
  readonly features: AuthFeature[] = [
    { icon: 'lock', title: 'Your own password', text: 'Only you know it. Nobody can read it later.' },
    { icon: 'key', title: 'Sign in with your email', text: 'Use it on the sign-in page of your workspace.' }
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
    private tenants: TenantService,
    private auth: AuthService,
    private router: Router
  ) {
    this.form = this.formBuilder.group({
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirmPassword: ['', [Validators.required]]
    }, { validators: passwordsMatch });
    this.resendForm = this.formBuilder.group({ email: ['', [Validators.required, trimmedEmail]] });
  }

  get name(): string {
    return this.tenants.current()?.theme.appName || this.tenants.current()?.name || 'HardwareDash';
  }

  get logoUrl(): string | null {
    return this.tenants.current()?.theme.logoUrl ?? null;
  }

  get loginLink(): string {
    return this.tenants.link('/auth/login');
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
      await this.auth.sendPasswordLink(email);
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
      await this.router.navigateByUrl(this.tenants.link('/home/dashboard'));
    } catch (error) {
      console.error('Setting the password failed.', error);
      this.errorMessage = (error as { message?: string })?.message || 'The password could not be saved. Try again.';
    } finally {
      this.busy = false;
    }
  }
}
