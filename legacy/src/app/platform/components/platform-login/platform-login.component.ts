import { Component, OnInit } from '@angular/core';
import { UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { PlatformService } from '../../service/platform.service';

@Component({
  selector: 'app-platform-login',
  templateUrl: './platform-login.component.html',
  styleUrls: ['./platform-login.component.scss'],
  standalone: false
})
export class PlatformLoginComponent implements OnInit {
  form: UntypedFormGroup;
  hidePassword = true;
  busy = false;
  submitted = false;
  errorMessage: string | null = null;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private platform: PlatformService,
    private router: Router
  ) {
    this.form = this.formBuilder.group({
      email: ['', [Validators.required, Validators.email]],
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
