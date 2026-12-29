import { ChangeDetectionStrategy, Component, effect, inject, input, model, output } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { Busy } from '../../../core/busy/busy.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { STATUS_LABELS, fromDateInput, toDateInput } from '../platform-subscription';
import { PlatformPlan, PlatformService, PlatformSubscription, SUBSCRIPTION_STATUSES } from '../platform.service';

const ERROR_TEXT: Record<string, string> = {
  'plan is retired': 'That plan is retired. Pick another plan.',
  'unknown plan': 'That plan does not exist. Refresh and try again.',
  'workspace not found': 'This workspace no longer exists. Refresh the list.'
};

/** Dialog that changes a workspace's plan, status, dates and note. Emits `saved` after the change is stored. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-edit-subscription-dialog',
  templateUrl: './edit-subscription-dialog.component.html',
  styleUrls: ['./edit-subscription-dialog.component.scss'],
  imports: [ReactiveFormsModule, DialogModule, ...UI]
})
export class EditSubscriptionDialogComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly platform = inject(PlatformService);
  private readonly notifier = inject(Notifier);
  private readonly busy = inject(Busy);

  readonly visible = model(false);
  readonly subscription = input<PlatformSubscription | null>(null);
  readonly plans = input<PlatformPlan[]>([]);
  readonly saved = output<void>();

  readonly statusOptions = SUBSCRIPTION_STATUSES.map(value => ({ value, label: STATUS_LABELS[value] }));
  readonly form = this.formBuilder.nonNullable.group({
    planCode: ['', Validators.required],
    status: ['trialing' as PlatformSubscription['status'], Validators.required],
    trialEndsAt: [''],
    currentPeriodEnd: [''],
    notes: ['', Validators.maxLength(500)]
  });

  saving = false;
  error: string | null = null;

  constructor() {
    // Opening the dialog loads the chosen workspace into the form.
    effect(() => {
      const sub = this.subscription();
      if (this.visible() && sub) {
        this.form.reset({
          planCode: sub.planCode,
          status: sub.status,
          trialEndsAt: toDateInput(sub.trialEndsAt),
          currentPeriodEnd: toDateInput(sub.currentPeriodEnd),
          notes: sub.notes ?? ''
        });
        this.error = null;
      }
    });
  }

  /** Active plans, plus the plan the workspace is on even when that plan is retired. */
  get planOptions(): { value: string; label: string }[] {
    const current = this.subscription()?.planCode;
    return this.plans()
      .filter(plan => plan.isActive || plan.code === current)
      .map(plan => ({
        value: plan.code,
        label: `${plan.name} (${plan.maxUsers === null ? 'unlimited users' : plan.maxUsers + ' users'})${plan.isActive ? '' : ', retired'}`
      }));
  }

  async save(): Promise<void> {
    const sub = this.subscription();
    if (this.saving || !sub) {
      return;
    }
    this.error = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.saving = true;
    const release = this.busy.start('Saving the subscription...');
    try {
      await this.platform.setSubscription(sub.slug, {
        planCode: value.planCode,
        status: value.status,
        trialEndsAt: fromDateInput(value.trialEndsAt),
        currentPeriodEnd: fromDateInput(value.currentPeriodEnd),
        notes: value.notes.trim() || null
      });
      this.notifier.info(`Subscription of ${sub.name} updated.`);
      this.visible.set(false);
      this.saved.emit();
    } catch (error) {
      console.error('Subscription change failed.', error);
      const message = (error as { message?: string })?.message ?? '';
      this.error = ERROR_TEXT[message] ?? 'The subscription could not be saved. Try again.';
    } finally {
      this.saving = false;
      release();
    }
  }
}
