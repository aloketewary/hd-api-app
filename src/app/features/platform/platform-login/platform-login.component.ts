import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { UI } from '../../../core/ui';
import { AuthFeature, AuthLayoutComponent, focusFirstInvalid } from '../../../shared/auth-layout/auth-layout.component';
import { trimmedEmail } from '../../../core/validators';
import { PlatformService } from '../platform.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-login',
  templateUrl: './platform-login.component.html',
  imports: [ReactiveFormsModule, RouterLink, AuthLayoutComponent, ...UI]
})
export class PlatformLoginComponent implements OnInit {
  form: UntypedFormGroup;
  readonly features: AuthFeature[] = [
    { icon: 'building', title: 'Workspaces', text: 'Create, suspend and activate companies.' },
    { icon: 'credit-card', title: 'Subscriptions', text: 'Plans, trials and user limits at a glance.' },
    { icon: 'shield', title: 'Access', text: 'Super admins invite and manage platform admins.' }
  ];
  hidePassword = true;
  capsOn = false;
  busy = false;
  submitted = false;
  errorMessage: string | null = null;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private platform: PlatformService,
    private router: Router
  ) {
    this.form = this.formBuilder.group({
      email: ['', [Validators.required, trimmedEmail]],
      password: ['', [Validators.required]]
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      if (await this.platform.isPlatformAdmin()) {
        await this.router.navigate(['/platform/dashboard']);
      }
    } catch (error) {
      console.error('Platform access check failed', error);
    }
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
      await this.platform.signIn(email.trim(), password);
      await this.router.navigate(['/platform/dashboard']);
    } catch (error) {
      this.errorMessage = (error as { message?: string })?.message || 'Sign-in failed. Check your email and password.';
    } finally {
      this.busy = false;
    }
  }
}
