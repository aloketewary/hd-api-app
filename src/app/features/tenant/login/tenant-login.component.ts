import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { trimmedEmail } from '../../../core/validators';
import { UI } from '../../../core/ui';
import { AuthFeature, AuthLayoutComponent, focusFirstInvalid } from '../../../shared/auth-layout/auth-layout.component';

/**
 * Sign-in page of one workspace, branded with the tenant's name and logo.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tenant-login',
  templateUrl: './tenant-login.component.html',
  imports: [ReactiveFormsModule, RouterLink, AuthLayoutComponent, ...UI]
})
export class TenantLoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly tenants = inject(TenantService);

  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    email: ['', [Validators.required, trimmedEmail]],
    password: ['', [Validators.required]]
  });
  readonly features: AuthFeature[] = [
    { icon: 'box', title: 'Catalog', text: 'Products, variants, units and prices.' },
    { icon: 'tags', title: 'Stock', text: 'Stock levels for every variant.' },
    { icon: 'users', title: 'Team', text: 'Roles and permissions for each person.' }
  ];
  hidePassword = true;
  capsOn = false;
  busy = false;
  submitted = false;
  errorMessage: string | null = null;

  get tenant() {
    return this.tenants.current();
  }

  get name(): string {
    return this.tenant?.theme.appName || this.tenant?.name || 'HardwareDash';
  }

  get forgotLink(): string {
    return this.tenants.link('/auth/forgot-password');
  }

  onKey(event: KeyboardEvent): void {
    this.capsOn = event.getModifierState?.('CapsLock') === true;
  }

  fieldError(name: 'email' | 'password'): string | null {
    const control = this.form.controls[name];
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
      const { email, password } = this.form.value;
      await this.auth.signIn(email.trim(), password);
      await this.router.navigateByUrl(this.returnUrl());
    } catch (error) {
      this.errorMessage = (error as { message?: string })?.message || 'Sign-in failed. Check your email and password.';
    } finally {
      this.busy = false;
    }
  }

  /**
   * Where to go after sign-in: the page the visitor asked for, but only inside this workspace.
   */
  private returnUrl(): string {
    const requested = this.route.snapshot.queryParamMap.get('returnUrl');
    const home = this.tenants.link('/home');
    if (requested && requested.startsWith(`${home.replace(/\/home$/, '')}/`) && !requested.startsWith('//')) {
      return requested;
    }
    return home;
  }
}
