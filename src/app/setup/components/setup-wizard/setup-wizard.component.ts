import { Component } from '@angular/core';
import {
  AbstractControl,
  UntypedFormBuilder,
  UntypedFormControl,
  UntypedFormGroup,
  ValidationErrors,
  Validators
} from '@angular/forms';

export type SetupFieldName =
  | 'setupCode'
  | 'companyName'
  | 'adminFullName'
  | 'adminEmail'
  | 'password'
  | 'confirmPassword';

export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirmPassword = group.get('confirmPassword')?.value;
  // An empty confirm password is reported by the required validator instead.
  if (!confirmPassword) {
    return null;
  }
  return password === confirmPassword ? null : { mismatch: true };
}

@Component({
  selector: 'app-setup-wizard',
  templateUrl: './setup-wizard.component.html',
  styleUrls: ['./setup-wizard.component.scss'],
  standalone: false
})
export class SetupWizardComponent {
  state: 'form' | 'confirm-email' | 'sign-in' | 'finishing' | 'error' = 'form';
  errorMessage: string | null = null;
  submitted = false;
  setupForm: UntypedFormGroup;

  constructor(private formBuilder: UntypedFormBuilder) {
    this.setupForm = this.formBuilder.group({
      setupCode: new UntypedFormControl(
        '',
        Validators.compose([Validators.required])
      ),
      companyName: new UntypedFormControl(
        '',
        Validators.compose([Validators.required])
      ),
      adminFullName: new UntypedFormControl(
        '',
        Validators.compose([Validators.required])
      ),
      adminEmail: new UntypedFormControl(
        '',
        Validators.compose([Validators.required, Validators.email])
      ),
      password: new UntypedFormControl(
        '',
        Validators.compose([Validators.required, Validators.minLength(8)])
      ),
      confirmPassword: new UntypedFormControl(
        '',
        Validators.compose([Validators.required])
      )
    }, { validators: passwordsMatch });
  }

  fieldError(name: SetupFieldName): string | null {
    const control = this.setupForm.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    if (control.hasError('minlength')) {
      return 'Password must be at least 8 characters.';
    }
    if (name === 'confirmPassword' && this.setupForm.hasError('mismatch')) {
      return 'Passwords do not match.';
    }
    return null;
  }

  onSubmit(): void {
    this.submitted = true;
    if (this.setupForm.invalid) {
      return;
    }
    // Task 4.3 wires the submit path here.
  }
}
