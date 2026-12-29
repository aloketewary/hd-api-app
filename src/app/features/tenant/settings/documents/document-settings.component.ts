import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Notifier } from '../../../../core/notifier.service';
import { DEFAULT_QUOTE_VALID_DAYS, PREF, quoteValidDays } from '../../../../core/tenant/tenant-display';
import { UI } from '../../../../core/ui';
import { PreferencesService, preferencesErrorMessage } from '../preferences.service';

export const QUOTE_VALID_CHOICES = [3, 7, 15, 30] as const;
/** What a bill says at the bottom when the workspace has not written anything. */
export const DEFAULT_BILL_FOOTER = 'Thank you.';

/**
 * Documents tab of Settings: the line at the foot of a bill, the terms printed under it, and how long a new quotation
 * stays valid. The business name, GST number, address and contact details come from the Business tab.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-document-settings',
  templateUrl: './document-settings.component.html',
  styleUrls: ['../settings-section.scss'],
  imports: [ReactiveFormsModule, ...UI]
})
export class DocumentSettingsComponent {
  private readonly preferences = inject(PreferencesService);
  private readonly notifier = inject(Notifier);

  readonly defaultFooter = DEFAULT_BILL_FOOTER;
  readonly validChoices = QUOTE_VALID_CHOICES.map(days => ({ value: days, label: `${days} days` }));
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    footer: [this.preferences.current()[PREF.billFooter] ?? '', [Validators.maxLength(200)]],
    terms: [this.preferences.current()[PREF.billTerms] ?? '', [Validators.maxLength(1000)]],
    quoteValidDays: [quoteValidDays(this.preferences.current(), QUOTE_VALID_CHOICES)]
  });

  saving = false;
  saveError: string | null = null;

  fieldError(name: 'footer' | 'terms'): string | null {
    const control = this.form.controls[name];
    return control.touched && control.hasError('maxlength') ? `Use ${control.getError('maxlength').requiredLength} characters at most.` : null;
  }

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.saveError = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    try {
      const value = this.form.getRawValue();
      await this.preferences.save({
        [PREF.billFooter]: String(value.footer ?? ''),
        [PREF.billTerms]: String(value.terms ?? ''),
        // The default is not stored, so a workspace that never changed it follows any later change of the default.
        [PREF.quoteValidDays]: Number(value.quoteValidDays) === DEFAULT_QUOTE_VALID_DAYS ? '' : String(value.quoteValidDays)
      });
      this.notifier.info('The document settings were saved.');
      this.form.markAsPristine();
    } catch (error) {
      console.error('Saving the document settings failed.', error);
      this.saveError = preferencesErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }
}
