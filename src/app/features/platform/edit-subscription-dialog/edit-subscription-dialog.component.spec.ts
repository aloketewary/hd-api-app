import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MessageService } from '@openng/optimus-ui/api';
import { PlatformPlan, PlatformService, PlatformSubscription } from '../platform.service';
import { EditSubscriptionDialogComponent } from './edit-subscription-dialog.component';

describe('EditSubscriptionDialogComponent', () => {
  let platform: jasmine.SpyObj<PlatformService>;
  const plans: PlatformPlan[] = [{ code: 'standard', name: 'Standard', maxUsers: 25, isActive: true } as PlatformPlan];
  const sub: PlatformSubscription = {
    slug: 'acme', name: 'Acme', tenantStatus: 'active', planCode: 'standard', planName: 'Standard', maxUsers: 25, userCount: 3,
    status: 'trialing', trialEndsAt: '2020-03-01T23:59:59.000Z', currentPeriodEnd: null, notes: null, updatedAt: '2027-01-01T00:00:00Z'
  };

  beforeEach(() => {
    platform = jasmine.createSpyObj<PlatformService>('PlatformService', ['setSubscription']);
    platform.setSubscription.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [{ provide: PlatformService, useValue: platform }, MessageService, provideNoopAnimations()]
    });
  });

  function open(subscription: PlatformSubscription = sub) {
    const fixture = TestBed.createComponent(EditSubscriptionDialogComponent);
    fixture.componentRef.setInput('subscription', subscription);
    fixture.componentRef.setInput('plans', plans);
    fixture.componentInstance.visible.set(true);
    fixture.detectChanges();
    return fixture;
  }

  it('saves an old expired trial when its date is left alone', async () => {
    const fixture = open();
    fixture.componentInstance.form.patchValue({ notes: 'asked for more time' });
    await fixture.componentInstance.save();
    expect(platform.setSubscription).toHaveBeenCalled();
  });

  it('refuses a new trial end in the past and shows it under the field', async () => {
    const fixture = open();
    fixture.componentInstance.form.patchValue({ trialEndsAt: '2021-01-01' });
    await fixture.componentInstance.save();
    expect(platform.setSubscription).not.toHaveBeenCalled();
    expect(fixture.componentInstance.dateError('trialEndsAt')).toBe('The trial end cannot be in the past.');
  });

  it('needs a trial end date once the status is trial', async () => {
    const fixture = open({ ...sub, status: 'active', trialEndsAt: null });
    fixture.componentInstance.form.patchValue({ status: 'trialing' });
    await fixture.componentInstance.save();
    expect(platform.setSubscription).not.toHaveBeenCalled();
    expect(fixture.componentInstance.dateError('trialEndsAt')).toBe('Set the date the trial ends.');
  });

  it('shows no date error before the person has touched a field or pressed Save', () => {
    const fixture = open();
    fixture.componentInstance.form.patchValue({ trialEndsAt: '' });
    expect(fixture.componentInstance.dateError('trialEndsAt')).toBeNull();
  });
});
