import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { Notifier } from '../../../../core/notifier.service';
import { IDLE_SIGNOUT_CHOICES, PREF, idleSignOutMinutes } from '../../../../core/tenant/tenant-display';
import { UI } from '../../../../core/ui';
import { PreferencesService, preferencesErrorMessage } from '../preferences.service';

/** "30 minutes", "1 hour", "8 hours". */
export function minutesLabel(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} minutes`;
  }
  const hours = minutes / 60;
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

/**
 * Security tab of Settings: how long a signed-in screen may sit untouched before the person is signed out. It applies to
 * everyone in the workspace, on the screen they are using, and warns a minute before.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-security-settings',
  templateUrl: './security-settings.component.html',
  styleUrls: ['../settings-section.scss'],
  imports: [ReactiveFormsModule, ...UI]
})
export class SecuritySettingsComponent {
  private readonly preferences = inject(PreferencesService);
  private readonly notifier = inject(Notifier);

  readonly choices = [
    { value: 0, label: 'Never' },
    ...IDLE_SIGNOUT_CHOICES.map(minutes => ({ value: minutes as number, label: minutesLabel(minutes) }))
  ];
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    idle: [idleSignOutMinutes(this.preferences.current())]
  });

  saving = false;
  saveError: string | null = null;

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.saveError = null;
    this.saving = true;
    try {
      const minutes = Number(this.form.getRawValue().idle);
      await this.preferences.save({ [PREF.idleSignOutMinutes]: minutes > 0 ? String(minutes) : '' });
      this.notifier.info('The security settings were saved.');
      this.form.markAsPristine();
    } catch (error) {
      console.error('Saving the security settings failed.', error);
      this.saveError = preferencesErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }
}
