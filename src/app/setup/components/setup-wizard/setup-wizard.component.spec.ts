import { FormBuilder } from '@angular/forms';
import { Router } from '@angular/router';
import { SetupService } from '../../service/setup.service';
import { SetupWizardComponent } from './setup-wizard.component';

describe('SetupWizardComponent', () => {
  let component: SetupWizardComponent;
  let setup: jasmine.SpyObj<SetupService>;

  beforeEach(() => {
    setup = jasmine.createSpyObj<SetupService>('SetupService', ['beginSetup', 'signUpAdmin']);
    component = new SetupWizardComponent(new FormBuilder(), setup, {} as Router);
  });

  it('validates only the current step before moving forward', () => {
    component.nextStep();

    expect(component.currentStepIndex).toBe(0);
    expect(component.setupForm.controls.setupCode.touched).toBeTrue();
    expect(component.setupForm.controls.companyName.touched).toBeFalse();

    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();

    expect(component.currentStepIndex).toBe(1);
    expect(component.isStepCompleted(0)).toBeTrue();
  });

  it('allows returning to completed steps but blocks navigation ahead', () => {
    component.goToStep(1);
    component.goToStep(2);
    expect(component.currentStepIndex).toBe(0);

    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.goToStep(0);

    expect(component.currentStepIndex).toBe(0);
    expect(component.canNavigateToStep(1)).toBeFalse();
    component.goToStep(1);
    expect(component.currentStepIndex).toBe(0);
  });

  it('keeps progression on the current step when that step is invalid', () => {
    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.nextStep();

    expect(component.currentStepIndex).toBe(1);
    expect(component.setupForm.controls.companyName.touched).toBeTrue();
    expect(component.setupForm.controls.adminFullName.touched).toBeFalse();
  });

  it('clears completed stages when an earlier value changes and requires each stage again', () => {
    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.setupForm.controls.companyName.setValue('HardwareDash');
    component.nextStep();

    expect(component.currentStepIndex).toBe(2);
    expect(component.isStepCompleted(0)).toBeTrue();
    expect(component.isStepCompleted(1)).toBeTrue();

    component.goToStep(0);
    component.setupForm.controls.setupCode.setValue('');

    expect(component.isStepCompleted(0)).toBeFalse();
    expect(component.isStepCompleted(1)).toBeFalse();
    expect(component.canNavigateToStep(1)).toBeFalse();

    component.nextStep();
    component.goToStep(1);
    expect(component.currentStepIndex).toBe(0);

    component.setupForm.controls.setupCode.setValue('replacement-code');
    component.nextStep();
    expect(component.currentStepIndex).toBe(1);
    expect(component.canNavigateToStep(2)).toBeFalse();

    component.setupForm.controls.companyName.setValue('');
    component.nextStep();
    component.goToStep(2);
    expect(component.currentStepIndex).toBe(1);

    component.setupForm.controls.companyName.setValue('HardwareDash');
    component.nextStep();
    expect(component.currentStepIndex).toBe(2);
  });

  it('runs full validation and returns to the first invalid step before submission', async () => {
    component.setupForm.controls.setupCode.setValue('one-time-code');
    component.nextStep();
    component.setupForm.controls.companyName.setValue('HardwareDash');
    component.nextStep();
    component.setupForm.controls.companyName.setValue('');

    await component.onSubmit();

    expect(component.currentStepIndex).toBe(1);
    expect(component.setupForm.controls.companyName.touched).toBeTrue();
    expect(setup.beginSetup).not.toHaveBeenCalled();
    expect(setup.signUpAdmin).not.toHaveBeenCalled();
  });
});
