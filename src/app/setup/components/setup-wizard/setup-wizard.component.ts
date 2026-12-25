import { Component, OnInit } from '@angular/core';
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
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { SignUpAdminResult, SetupService } from '../../service/setup.service';

export type SetupFieldName =
  | 'setupCode'
  | 'companyName'
  | 'adminFullName'
  | 'adminEmail'
  | 'password'
  | 'confirmPassword';

type SignInFieldName = 'email' | 'password';
type CompletionStage = 'complete' | 'sign-out' | 'navigate';
type ErrorAction = 'check-session' | CompletionStage | null;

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

function errorMessage(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message.trim() ? message : fallback;
}

function lowerCaseMessage(error: unknown): string {
  return errorMessage(error, '').toLowerCase();
}

@Component({
  selector: 'app-setup-wizard',
  templateUrl: './setup-wizard.component.html',
  styleUrls: ['./setup-wizard.component.scss'],
  standalone: false
})
export class SetupWizardComponent implements OnInit {
  state: 'form' | 'confirm-email' | 'sign-in' | 'checking-session' | 'finishing' | 'error' = 'form';
  errorMessage: string | null = null;
  signInNotice: string | null = null;
  resendMessage: string | null = null;
  confirmationExpired = false;
  errorAction: ErrorAction = null;
  submitted = false;
  signInSubmitted = false;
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
  signInForm: UntypedFormGroup;

  private completionStage: CompletionStage | null = null;

  constructor(
    private formBuilder: UntypedFormBuilder,
    private setup: SetupService,
    private supabase: SupabaseService,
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
    this.signInForm = this.formBuilder.group({
      email: new UntypedFormControl('', Validators.compose([Validators.required, Validators.email])),
      password: new UntypedFormControl('', Validators.compose([Validators.required]))
    });

    this.steps.forEach((step, stepIndex) => {
      step.fields.forEach((field) => {
        this.setupForm.controls[field].valueChanges.subscribe(() => this.clearCompletedStepsFrom(stepIndex));
      });
    });
  }

  ngOnInit(): void {
    void this.resumeSetup();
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

  signInFieldError(name: SignInFieldName): string | null {
    const control = this.signInForm.controls[name];
    if (!control.touched && !this.signInSubmitted) {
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
    this.completionStage = null;
    try {
      const { setupCode, companyName, adminFullName, adminEmail, password } = this.setupForm.value;
      try {
        await this.setup.beginSetup({ setupCode, companyName, adminFullName, adminEmail });
      } catch (error) {
        this.showBeginError(error);
        return;
      }

      let result: SignUpAdminResult;
      try {
        result = await this.setup.signUpAdmin(adminEmail, password);
      } catch (error) {
        console.error('Admin sign-up failed.', error);
        this.errorMessage = errorMessage(error, 'Account could not be created. Check your details and try again.');
        return;
      }

      if (result.alreadyRegistered) {
        this.setSignInEmail(adminEmail);
        this.signInNotice = 'This email already has an account. Sign in to finish setup.';
        this.confirmationExpired = false;
        this.state = 'sign-in';
      } else {
        this.confirmationExpired = false;
        this.resendMessage = null;
        this.state = 'confirm-email';
      }
    } finally {
      this.busy = false;
    }
  }

  async onSignInSubmit(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.signInSubmitted = true;
    this.errorMessage = null;
    if (this.signInForm.invalid) {
      this.signInForm.markAllAsTouched();
      return;
    }

    this.busy = true;
    try {
      const { email, password } = this.signInForm.value;
      try {
        await this.setup.signInAdmin(email, password);
      } catch (error) {
        console.error('Admin sign-in failed.', error);
        this.errorMessage = errorMessage(error, 'Sign-in failed. Check your email and password, then try again.');
        return;
      }
      await this.completeSetupAndFinish();
    } finally {
      this.busy = false;
    }
  }

  async resumeSetup(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      await this.checkSessionAndResume();
    } finally {
      this.busy = false;
    }
  }

  async retryError(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      if (this.errorAction === 'check-session') {
        await this.checkSessionAndResume();
      } else if (this.errorAction) {
        await this.completeSetupAndFinish();
      }
    } finally {
      this.busy = false;
    }
  }

  useSignIn(): void {
    this.setSignInEmail(this.setupForm.value.adminEmail);
    this.signInNotice = null;
    this.confirmationExpired = false;
    this.resendMessage = null;
    this.errorMessage = null;
    this.state = 'sign-in';
  }

  async resendConfirmation(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.signInSubmitted = true;
    this.signInForm.controls.email.markAsTouched();
    this.resendMessage = null;
    this.errorMessage = null;
    const emailControl = this.signInForm.controls.email;
    if (emailControl.invalid) {
      return;
    }
    if (!environment.APP_BASE_URL) {
      this.errorMessage = 'App base URL is not configured.';
      return;
    }

    this.busy = true;
    try {
      const { error } = await this.supabase.auth.resend({
        type: 'signup',
        email: emailControl.value,
        options: { emailRedirectTo: `${environment.APP_BASE_URL}/setup` }
      });
      if (error) {
        throw error;
      }
      this.confirmationExpired = false;
      this.resendMessage = `A new confirmation link was sent to ${emailControl.value}.`;
    } catch (error) {
      console.error('Confirmation email resend failed.', error);
      this.errorMessage = errorMessage(error, 'Could not resend the confirmation email. Check the address and try again.');
    } finally {
      this.busy = false;
    }
  }

  private async checkSessionAndResume(): Promise<void> {
    this.state = 'checking-session';
    this.errorMessage = null;
    this.errorAction = null;
    try {
      const { data, error } = await this.supabase.getSession();
      if (error) {
        throw error;
      }
      if (data.session) {
        await this.completeSetupAndFinish();
      } else if (this.isAuthCallback()) {
        this.setSignInEmail(this.setupForm.value.adminEmail);
        this.confirmationExpired = this.isExpiredConfirmationCallback();
        this.signInNotice = null;
        this.resendMessage = null;
        this.state = 'sign-in';
      } else {
        this.confirmationExpired = false;
        this.state = 'form';
      }
    } catch (error) {
      console.error('Could not resume first-run setup.', error);
      this.errorMessage = errorMessage(error, 'Could not check the confirmation session. Try again.');
      this.errorAction = 'check-session';
      this.state = 'error';
    }
  }

  private async completeSetupAndFinish(): Promise<void> {
    this.state = 'finishing';
    this.errorMessage = null;
    this.errorAction = null;
    try {
      if (this.completionStage === null || this.completionStage === 'complete') {
        this.completionStage = 'complete';
        await this.setup.completeSetup();
        this.setup.markCompleted();
        this.completionStage = 'sign-out';
      }
      if (this.completionStage === 'sign-out') {
        const { error } = await this.supabase.signOut();
        if (error) {
          throw error;
        }
        this.completionStage = 'navigate';
      }
      const navigated = await this.router.navigate(['/auth/login']);
      if (!navigated) {
        throw new Error('Setup is complete, but the login page could not be opened.');
      }
      this.completionStage = null;
    } catch (error) {
      console.error('Setup completion failed.', error);
      this.errorMessage = errorMessage(error, 'Setup could not finish. Try again.');
      this.errorAction = this.completionStage;
      this.state = 'error';
    }
  }

  private callbackParameters(): URLSearchParams {
    const callbackData = this.router.url.split(/[?#]/).slice(1).join('&').replace(/&amp;/g, '&');
    return new URLSearchParams(callbackData);
  }

  private isAuthCallback(): boolean {
    const parameters = this.callbackParameters();
    return ['code', 'access_token', 'error', 'error_code'].some((name) => parameters.has(name));
  }

  private isExpiredConfirmationCallback(): boolean {
    const parameters = this.callbackParameters();
    const code = parameters.get('error_code');
    const description = parameters.get('error_description') ?? '';
    return code === 'otp_expired' ||
      (parameters.get('error') === 'access_denied' && /invalid|expired/i.test(description));
  }

  private setSignInEmail(email: string | null | undefined): void {
    if (!this.signInForm.controls.email.value && email) {
      this.signInForm.controls.email.setValue(email);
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
      void this.router.navigate(['/auth/login']).catch((navigationError) => {
        console.error('Could not open the login page.', navigationError);
      });
    } else {
      this.errorMessage = errorMessage(error, 'Setup could not start. Check your details and try again.');
    }
  }
}
