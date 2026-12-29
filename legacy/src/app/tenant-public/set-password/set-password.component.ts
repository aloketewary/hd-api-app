import { Component, OnInit } from '@angular/core';
import { AbstractControl, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { OptimusImportModule } from '../../optimus-import/optimus-import.module';
import { SupabaseService } from '../../shared/service/supabase/supabase.service';
import { TenantService } from '../../shared/service/tenant/tenant.service';

export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const confirm = group.get('confirmPassword')?.value;
  // An empty confirmation is reported by the required validator instead.
  if (!confirm) {
    return null;
  }
  return group.get('password')?.value === confirm ? null : { mismatch: true };
}

/**
 * Where an invited tenant admin lands from the emailed link. Supabase puts a session in the URL,
 * and this page lets the admin choose a password before entering the workspace.
 */
@Component({
  selector: 'app-set-password',
  templateUrl: './set-password.component.html',
  styleUrls: ['./set-password.component.scss'],
  imports: [ReactiveFormsModule, RouterLink, OptimusImportModule]
})
export class SetPasswordComponent implements OnInit {
  state: 'checking' | 'form' | 'no-session' = 'checking';
  form: UntypedFormGroup;
  hidePassword = true;
  busy = false;
  submitted = false;
  errorMessage: string | null = null;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private supabase: SupabaseService,
    private tenants: TenantService,
    private router: Router
  ) {
    this.form = this.formBuilder.group({
      password: ['', [Validators.required, Validators.minLength(8)]],
      confirmPassword: ['', [Validators.required]]
    }, { validators: passwordsMatch });
  }

  get name(): string {
    return this.tenants.current?.theme.appName || this.tenants.current?.name || 'HardwareDash';
  }

  get loginLink(): string {
    return this.tenants.link('/auth/login');
  }

  async ngOnInit(): Promise<void> {
    try {
      // getSession waits for the client to read the session out of the link.
      const { data } = await this.supabase.getSession();
      this.state = data.session ? 'form' : 'no-session';
    } catch (error) {
      console.error('Could not read the invitation session.', error);
      this.state = 'no-session';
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
      const { error } = await this.supabase.auth.updateUser({ password: this.form.value.password });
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
