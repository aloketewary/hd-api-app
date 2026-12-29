import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { DATE_FORMATS, DateFormat, NUMBER_FORMATS, NumberFormat, TIME_FORMATS, TimeFormat, previewDisplay } from '../../../../core/format/display-format';
import { Notifier } from '../../../../core/notifier.service';
import { PREF, displayFromPreferences } from '../../../../core/tenant/tenant-display';
import { UI } from '../../../../core/ui';
import { SkeletonComponent } from '../../../../shared/skeleton/skeleton.component';
import { BillingSettingsService, billingSettingsErrorMessage, timeZoneNames } from '../../billing-settings/billing-settings.service';
import { PreferencesService, preferencesErrorMessage } from '../preferences.service';

interface Choice<T extends string> {
  value: T;
  label: string;
}
const AUTO = 'auto';

/**
 * Regional tab of Settings: the time zone, how dates, times and amounts are written, and the currency symbol. The time zone
 * decides what "today" is for the dashboard and for bill numbers. The rest only changes how things are shown.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-regional-settings',
  templateUrl: './regional-settings.component.html',
  styleUrls: ['../settings-section.scss'],
  imports: [SkeletonComponent, ReactiveFormsModule, ...UI]
})
export class RegionalSettingsComponent implements OnInit {
  private readonly billing = inject(BillingSettingsService);
  private readonly preferences = inject(PreferencesService);
  private readonly notifier = inject(Notifier);

  readonly zones = timeZoneNames();
  readonly dateChoices: Choice<DateFormat>[] = [
    { value: AUTO, label: 'Follow the browser' },
    ...DATE_FORMATS.map(format => ({ value: format.value, label: `${format.label}  (${format.example})` }))
  ];
  readonly timeChoices: Choice<TimeFormat>[] = [
    { value: AUTO, label: 'Follow the browser' },
    ...TIME_FORMATS.map(format => ({ value: format.value, label: `${format.label}  (${format.example})` }))
  ];
  readonly numberChoices: Choice<NumberFormat>[] = [
    { value: AUTO, label: 'Follow the browser' },
    ...NUMBER_FORMATS.map(format => ({ value: format.value, label: `${format.label}  (${format.example})` }))
  ];

  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    timezone: ['', [Validators.required, Validators.maxLength(60)]],
    dateFormat: [AUTO],
    timeFormat: [AUTO],
    numberFormat: [AUTO],
    currencySymbol: ['', [Validators.maxLength(5)]]
  });

  loading = true;
  loadError: string | null = null;
  saving = false;
  saveError: string | null = null;
  submitted = false;

  ngOnInit(): void {
    void this.load();
  }

  /** The same moment and amount written the way the form now says, so the choice can be seen before it is saved. */
  get preview(): { dateTime: string; amount: string } {
    const value = this.form.getRawValue();
    return previewDisplay({
      dateFormat: value.dateFormat === AUTO ? 'auto' : value.dateFormat,
      timeFormat: value.timeFormat === AUTO ? 'auto' : value.timeFormat,
      numberFormat: value.numberFormat === AUTO ? 'auto' : value.numberFormat,
      currencySymbol: String(value.currencySymbol ?? '').trim().slice(0, 5),
      timeZone: String(value.timezone ?? '').trim()
    });
  }

  fieldError(name: 'timezone' | 'currencySymbol'): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('maxlength')) {
      return `Use ${control.getError('maxlength').requiredLength} characters at most.`;
    }
    return null;
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      const settings = await this.billing.load();
      const shown = displayFromPreferences(this.preferences.current(), settings.timezone);
      this.form.reset({
        timezone: settings.timezone,
        dateFormat: shown.dateFormat,
        timeFormat: shown.timeFormat,
        numberFormat: shown.numberFormat,
        currencySymbol: shown.currencySymbol
      });
      this.submitted = false;
    } catch (error) {
      console.error('Could not load the regional settings.', error);
      this.loadError = 'The regional settings could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.submitted = true;
    this.saveError = null;
    this.form.controls['timezone'].setValue(String(this.form.controls['timezone'].value ?? '').trim());
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    try {
      const value = this.form.getRawValue();
      await this.billing.savePartial({ timezone: value.timezone });
      await this.preferences.save({
        [PREF.dateFormat]: value.dateFormat === AUTO ? '' : value.dateFormat,
        [PREF.timeFormat]: value.timeFormat === AUTO ? '' : value.timeFormat,
        [PREF.numberFormat]: value.numberFormat === AUTO ? '' : value.numberFormat,
        [PREF.currencySymbol]: String(value.currencySymbol ?? '').trim()
      });
      this.notifier.info('The regional settings were saved.');
      this.submitted = false;
      this.form.markAsPristine();
    } catch (error) {
      console.error('Saving the regional settings failed.', error);
      const code = (error as { code?: unknown } | null)?.code;
      this.saveError = code === 'P0001' ? billingSettingsErrorMessage(error) : preferencesErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }
}
