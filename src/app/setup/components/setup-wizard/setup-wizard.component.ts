import { Component } from '@angular/core';
import {
  AbstractControl,
  UntypedFormBuilder,
  UntypedFormControl,
  UntypedFormGroup,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { Router } from '@angular/router';
import { environment } from 'src/environments/environment';
import { SetupService } from '../../service/setup.service';

export type SetupFieldName =
  | 'setupCode'
  | 'companyName'
  | 'adminFullName'
  | 'adminEmail'
  | 'password'
  | 'confirmPassword';

interface SetupStep {
  label: string;
  title: string;
  description: string;
  fields: SetupFieldName[];
}

export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value;
  const confirmPassword = group.get('confirmPassword')?.value;
  // An empty confirm password is reported by the required validator instead.
  if (!confirmPassword) {
    return null;
  }
  return password === confirmPassword ? null : { mismatch: true };
}

function lowerCaseMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message.toLowerCase() : '';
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
  busy = false;
  hidePassword = true;
  hideConfirmPassword = true;
  currentStepIndex = 0;
  readonly completedSteps = new Set<number>();
  readonly steps: SetupStep[] = [
    {
      label: 'Setup Code',
      title: 'Enter the Setup Code',
      description: 'Use the one-time code generated in the Supabase SQL editor to authorize this first-time setup.',
      fields: ['setupCode']
    },
    {
      label: 'Company details',
      title: 'Add company details',
      description: 'Choose the company name that will appear in HardwareDash.',
      fields: ['companyName']
    },
    {
      label: 'Admin account',
      title: 'Create the admin account',
      description: 'Use an email address you can open. HardwareDash sends a confirmation link there.',
      fields: ['adminFullName', 'adminEmail', 'password', 'confirmPassword']
    }
  ];
  setupForm: UntypedFormGroup;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private setup: SetupService,
    private router: Router
  ) {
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

    this.steps.forEach((step, stepIndex) => {
      step.fields.forEach((field) => {
        this.setupForm.controls[field].valueChanges.subscribe(() => this.clearCompletedStepsFrom(stepIndex));
      });
    });
  }

  get currentStep(): SetupStep {
    return this.steps[this.currentStepIndex];
  }

  /** Lists the hint and error element IDs that describe a field, for screen readers. */
  describedBy(name: SetupFieldName, hintId?: string): string | null {
    const ids = [hintId, this.fieldError(name) ? `${name}-error` : null].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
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

  isStepCompleted(stepIndex: number): boolean {
    return this.completedSteps.has(stepIndex);
  }

  canNavigateToStep(stepIndex: number): boolean {
    return stepIndex >= 0 && stepIndex < this.steps.length &&
      (stepIndex <= this.currentStepIndex || this.completedSteps.has(stepIndex));
  }

  goToStep(stepIndex: number): void {
    if (this.busy || !this.canNavigateToStep(stepIndex)) {
      return;
    }
    if (stepIndex !== this.currentStepIndex) {
      this.currentStepIndex = stepIndex;
      this.errorMessage = null;
    }
  }

  previousStep(): void {
    this.goToStep(this.currentStepIndex - 1);
  }

  nextStep(): void {
    if (this.busy || this.currentStepIndex >= this.steps.length - 1) {
      return;
    }
    if (!this.validateStep(this.currentStepIndex)) {
      this.clearCompletedStepsFrom(this.currentStepIndex);
      return;
    }
    this.completedSteps.add(this.currentStepIndex);
    this.currentStepIndex += 1;
    this.errorMessage = null;
  }

  async onSubmit(): Promise<void> {
    if (this.busy) {
      return;
    }
    if (this.currentStepIndex < this.steps.length - 1) {
      this.nextStep();
      return;
    }

    this.submitted = true;
    this.errorMessage = null;
    this.setupForm.updateValueAndValidity();
    if (this.setupForm.invalid) {
      this.setupForm.markAllAsTouched();
      const firstInvalidStep = this.steps.findIndex((step) => this.stepHasErrors(step));
      if (firstInvalidStep !== -1) {
        this.clearCompletedStepsFrom(firstInvalidStep);
        this.currentStepIndex = firstInvalidStep;
      }
      return;
    }
    this.completedSteps.add(this.currentStepIndex);
    if (!environment.APP_BASE_URL) {
      this.errorMessage = 'App base URL is not configured.';
      return;
    }

    this.busy = true;
    try {
      const { setupCode, companyName, adminFullName, adminEmail } = this.setupForm.value;
      try {
        await this.setup.beginSetup({ setupCode, companyName, adminFullName, adminEmail });
      } catch (error) {
        this.showBeginError(error);
        return;
      }

      try {
        const result = await this.setup.signUpAdmin(adminEmail, this.setupForm.value.password);
        this.state = result.alreadyRegistered ? 'sign-in' : 'confirm-email';
      } catch (error) {
        console.error('Admin sign-up failed.', error);
        this.errorMessage = 'Account could not be created. Check your details and try again.';
      }
    } finally {
      this.busy = false;
    }
  }

  private validateStep(stepIndex: number): boolean {
    const step = this.steps[stepIndex];
    step.fields.forEach((name) => this.setupForm.controls[name].markAsTouched());
    this.setupForm.updateValueAndValidity();
    return !this.stepHasErrors(step);
  }

  private stepHasErrors(step: SetupStep): boolean {
    const hasInvalidControl = step.fields.some((name) => this.setupForm.controls[name].invalid);
    const hasPasswordMismatch = step.fields.includes('confirmPassword') && this.setupForm.hasError('mismatch');
    return hasInvalidControl || hasPasswordMismatch;
  }

  private clearCompletedStepsFrom(stepIndex: number): void {
    this.completedSteps.forEach((completedStep) => {
      if (completedStep >= stepIndex) {
        this.completedSteps.delete(completedStep);
      }
    });
  }

  private showBeginError(error: unknown): void {
    console.error('Begin setup failed.', error);
    const message = lowerCaseMessage(error);
    if (message.includes('invalid setup code')) {
      this.errorMessage = 'The Setup Code is incorrect.';
    } else if (message.includes('setup is already complete')) {
      this.errorMessage = 'Setup is already complete. Sign in instead.';
      this.router.navigate(['/auth/login']);
    } else {
      this.errorMessage = 'Setup could not start. Check your details and try again.';
    }
  }
}
