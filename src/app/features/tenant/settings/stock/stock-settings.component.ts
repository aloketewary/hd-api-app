import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { ConfirmService } from '../../../../core/confirm/confirm.service';
import { Notifier } from '../../../../core/notifier.service';
import { PREF, allowsNegativeStock } from '../../../../core/tenant/tenant-display';
import { UI } from '../../../../core/ui';
import { PreferencesService, preferencesErrorMessage } from '../preferences.service';
import { StockRulesService } from './stock-rules.service';

/** Largest default level the database accepts: 9 digits and up to 3 decimals. */
const MAX_LEVEL = 999999999;

/**
 * Stock tab of Settings: whether a bill may take an item below zero stock, and the reorder level a new stock row starts at.
 * The database applies both, so they hold for every way stock is changed, not only on this page.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-stock-settings',
  templateUrl: './stock-settings.component.html',
  styleUrls: ['../settings-section.scss'],
  imports: [ReactiveFormsModule, ...UI]
})
export class StockSettingsComponent {
  private readonly preferences = inject(PreferencesService);
  private readonly rules = inject(StockRulesService);
  private readonly notifier = inject(Notifier);
  private readonly confirm = inject(ConfirmService);

  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    allowNegative: [allowsNegativeStock(this.preferences.current())],
    defaultReorderLevel: [this.savedLevel(), [Validators.min(0), Validators.max(MAX_LEVEL)]]
  });

  saving = false;
  applying = false;
  saveError: string | null = null;
  submitted = false;

  private savedLevel(): number | null {
    const raw = this.preferences.current()[PREF.defaultReorderLevel];
    return raw === undefined || raw === '' ? null : Number(raw);
  }

  /** The default that is saved, which the apply button uses. The form may hold an edit that is not saved yet. */
  get saved(): number | null {
    const level = this.savedLevel();
    return level !== null && level > 0 ? level : null;
  }

  get levelError(): string | null {
    const control = this.form.controls['defaultReorderLevel'];
    if (!control.touched && !this.submitted) {
      return null;
    }
    return control.hasError('min') || control.hasError('max') ? 'Use a level of 0 or more. Leave it blank for none.' : null;
  }

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.submitted = true;
    this.saveError = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    try {
      const value = this.form.getRawValue();
      const level = value.defaultReorderLevel === null || value.defaultReorderLevel === '' ? null : Number(value.defaultReorderLevel);
      await this.preferences.save({
        [PREF.allowNegativeStock]: value.allowNegative ? 'yes' : '',
        // Zero is the same as none, so it is not stored.
        [PREF.defaultReorderLevel]: level !== null && level > 0 ? String(level) : ''
      });
      this.notifier.info('The stock settings were saved.');
      this.submitted = false;
      this.form.markAsPristine();
    } catch (error) {
      console.error('Saving the stock settings failed.', error);
      this.saveError = preferencesErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  async apply(): Promise<void> {
    const level = this.saved;
    if (this.applying || level === null) {
      return;
    }
    const confirmed = await this.confirm.ask({
      title: 'Apply the default level?',
      message: `Every item that has no reorder level yet gets ${level}. Items that already have a level keep it.`,
      confirmLabel: 'Apply'
    });
    if (!confirmed) {
      return;
    }
    this.applying = true;
    this.saveError = null;
    try {
      const changed = await this.rules.applyDefaultReorderLevel();
      this.notifier.info(changed === 0 ? 'Every item already has a level.' : `${changed} ${changed === 1 ? 'item was' : 'items were'} given a level of ${level}.`);
    } catch (error) {
      console.error('Applying the default reorder level failed.', error);
      const message = String((error as { message?: unknown } | null)?.message ?? '');
      this.saveError = (error as { code?: unknown } | null)?.code === 'P0001' && message ? message : 'The level could not be applied. Try again.';
    } finally {
      this.applying = false;
    }
  }
}
