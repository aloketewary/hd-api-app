import { TestBed } from '@angular/core/testing';
import { UntypedFormBuilder } from '@angular/forms';
import { PlatformService } from '../platform.service';
import { PlatformForgotPasswordComponent } from './platform-forgot-password.component';

describe('PlatformForgotPasswordComponent', () => {
  let component: PlatformForgotPasswordComponent;
  let platformSpy: jasmine.SpyObj<PlatformService>;

  beforeEach(() => {
    platformSpy = jasmine.createSpyObj<PlatformService>('PlatformService', ['sendPasswordLink']);
    platformSpy.sendPasswordLink.and.resolveTo();
    component = new PlatformForgotPasswordComponent(TestBed.inject(UntypedFormBuilder), platformSpy);
  });

  it('asks for an email before sending', async () => {
    await component.onSubmit();
    expect(platformSpy.sendPasswordLink).not.toHaveBeenCalled();
    expect(component.fieldError()).toBe('This field is required.');
  });

  it('sends the trimmed email and shows the confirmation', async () => {
    component.form.setValue({ email: '  admin@example.com ' });
    await component.onSubmit();
    expect(platformSpy.sendPasswordLink).toHaveBeenCalledOnceWith('admin@example.com');
    expect(component.sentTo).toBe('admin@example.com');
    expect(component.busy).toBeFalse();
  });

  it('shows the reason when sending fails and stays on the form', async () => {
    platformSpy.sendPasswordLink.and.rejectWith(new Error('Too many requests. Wait a minute and try again.'));
    component.form.setValue({ email: 'admin@example.com' });
    await component.onSubmit();
    expect(component.errorMessage).toBe('Too many requests. Wait a minute and try again.');
    expect(component.sentTo).toBeNull();
  });
});
