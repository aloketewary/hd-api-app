import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Notifier } from '../../../core/notifier.service';
import { PREF } from '../../../core/tenant/tenant-display';
import { UI } from '../../../core/ui';
import { amountWithin, indianPhone, validationMessage } from '../../../core/validators';
import { PreferencesService } from '../settings/preferences.service';
import {
  BillingSettings, BillingSettingsService, MONTHS, billingSettingsErrorMessage
} from './billing-settings.service';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The sales target is a `numeric(14, 2)` column. */
const MAX_TARGET = 999_999_999_999.99;

/**
 * Business tab of Settings: the GST number and contact details printed on bills, the month the financial year starts and the
 * monthly sales target. The time zone and the formats are on the Regional tab.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-billing-settings',
  templateUrl: './billing-settings.component.html',
  styleUrls: ['./billing-settings.component.scss'],
  imports: [SkeletonComponent, ReactiveFormsModule, ...UI]
})
export class BillingSettingsComponent implements OnInit {
  private readonly settings = inject(BillingSettingsService);
  private readonly notifier = inject(Notifier);
  private readonly preferences = inject(PreferencesService);
  readonly months = MONTHS.map((label, index) => ({ label, value: index + 1 }));
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    gstin: ['', [Validators.pattern(GSTIN)]],
    fyStartMonth: [4, [Validators.required]],
    monthlySalesTarget: [null, [Validators.min(0), amountWithin(MAX_TARGET, 2)]],
    phone: ['', [Validators.maxLength(30), indianPhone]],
    email: ['', [Validators.maxLength(120), Validators.email]],
    address: ['', [Validators.maxLength(300)]]
  });
  current: BillingSettings | null = null;
  loading = true;
  loadError: string | null = null;
  saving = false;
  submitted = false;
  saveError: string | null = null;

  ngOnInit(): void {
    void this.load();
  }

  /** The year a bill made today would be numbered in, as an example of what the month setting does. */
  get financialYearExample(): string {
    const start = Number(this.form.controls['fyStartMonth'].value);
    const now = new Date();
    if (start === 1) {
      return String(now.getFullYear());
    }
    const first = now.getMonth() + 1 >= start ? now.getFullYear() : now.getFullYear() - 1;
    return `${first}-${String((first + 1) % 100).padStart(2, '0')}`;
  }

  get changedYearStart(): boolean {
    return !!this.current && Number(this.form.controls['fyStartMonth'].value) !== this.current.fyStartMonth;
  }

  fieldError(name: 'gstin' | 'monthlySalesTarget' | 'phone' | 'email' | 'address'): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('pattern')) {
      return 'A GSTIN has 15 letters and digits, for example 27AAPFU0939F1ZV.';
    }
    if (control.hasError('min')) {
      return 'Use an amount of 0 or more. Leave it blank for no target.';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    return validationMessage(control);
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      this.apply(await this.settings.load());
    } catch (error) {
      console.error('Could not load the business settings.', error);
      this.loadError = 'The business settings could not be loaded. Try again.';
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
    this.form.controls['gstin'].setValue(String(this.form.controls['gstin'].value ?? '').trim().toUpperCase());
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    try {
      const value = this.form.getRawValue();
      const target = value.monthlySalesTarget === null || value.monthlySalesTarget === '' ? null : Number(value.monthlySalesTarget);
      const saved = await this.settings.savePartial({ gstin: value.gstin, fyStartMonth: Number(value.fyStartMonth), monthlySalesTarget: target });
      await this.preferences.save({
        [PREF.businessPhone]: String(value.phone ?? ''),
        [PREF.businessEmail]: String(value.email ?? ''),
        [PREF.businessAddress]: String(value.address ?? '')
      });
      this.notifier.info('The business settings were saved.');
      this.apply(saved);
    } catch (error) {
      console.error('Saving the business settings failed.', error);
      this.saveError = billingSettingsErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  private apply(settings: BillingSettings): void {
    this.current = settings;
    this.submitted = false;
    const saved = this.preferences.current();
    this.form.reset({
      gstin: settings.gstin,
      fyStartMonth: settings.fyStartMonth,
      monthlySalesTarget: settings.monthlySalesTarget,
      phone: saved[PREF.businessPhone] ?? '',
      email: saved[PREF.businessEmail] ?? '',
      address: saved[PREF.businessAddress] ?? ''
    });
  }
}
