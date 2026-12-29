import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import {
  BillingSettings, BillingSettingsService, MONTHS, billingSettingsErrorMessage, timeZoneNames
} from './billing-settings.service';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Billing settings: the workspace GST number, the month the financial year starts, the time zone and the monthly sales target. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-billing-settings',
  templateUrl: './billing-settings.component.html',
  styleUrls: ['./billing-settings.component.scss'],
  imports: [SkeletonComponent, ReactiveFormsModule, PlatformPageHeaderComponent, ...UI]
})
export class BillingSettingsComponent implements OnInit {
  private readonly settings = inject(BillingSettingsService);
  private readonly notifier = inject(Notifier);
  readonly months = MONTHS.map((label, index) => ({ label, value: index + 1 }));
  readonly zones = timeZoneNames();
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    gstin: ['', [Validators.pattern(GSTIN)]],
    fyStartMonth: [4, [Validators.required]],
    timezone: ['', [Validators.required, Validators.maxLength(60)]],
    monthlySalesTarget: [null, [Validators.min(0), Validators.max(9999999999999)]]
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

  fieldError(name: 'gstin' | 'timezone' | 'monthlySalesTarget'): string | null {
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
    if (control.hasError('min') || control.hasError('max')) {
      return 'Use an amount of 0 or more. Leave it blank for no target.';
    }
    if (control.hasError('maxlength')) {
      return 'Use 60 characters at most.';
    }
    return null;
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      this.apply(await this.settings.load());
    } catch (error) {
      console.error('Could not load the billing settings.', error);
      this.loadError = 'The billing settings could not be loaded. Try again.';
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
    this.form.controls['timezone'].setValue(String(this.form.controls['timezone'].value ?? '').trim());
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    try {
      const value = this.form.getRawValue();
      const target = value.monthlySalesTarget === null || value.monthlySalesTarget === '' ? null : Number(value.monthlySalesTarget);
      const next: BillingSettings = { gstin: value.gstin, fyStartMonth: Number(value.fyStartMonth), timezone: value.timezone, monthlySalesTarget: target };
      await this.settings.save(next);
      this.notifier.info('The billing settings were saved.');
      this.apply(next);
    } catch (error) {
      console.error('Saving the billing settings failed.', error);
      this.saveError = billingSettingsErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  private apply(settings: BillingSettings): void {
    this.current = settings;
    this.submitted = false;
    this.form.reset({ gstin: settings.gstin, fyStartMonth: settings.fyStartMonth, timezone: settings.timezone, monthlySalesTarget: settings.monthlySalesTarget });
  }
}
