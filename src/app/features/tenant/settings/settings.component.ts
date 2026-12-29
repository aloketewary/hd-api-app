import { ChangeDetectionStrategy, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { Busy } from '../../../core/busy/busy.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { Branding, logoProblem, SettingsService, settingsErrorMessage } from './settings.service';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

/** The colour shown in the picker when the workspace uses the default. It matches the app's own gold. */
const DEFAULT_COLOR = '#f5b800';

/**
 * Settings page: the workspace's display name, colour and logo.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-settings',
  templateUrl: './settings.component.html',
  styleUrls: ['./settings.component.scss'],
  imports: [SkeletonComponent, ReactiveFormsModule, PlatformPageHeaderComponent, ...UI]
})
export class SettingsComponent implements OnInit, OnDestroy {
  private readonly settings = inject(SettingsService);
  private readonly notifier = inject(Notifier);
  private readonly busy = inject(Busy);

  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    appName: ['', [Validators.maxLength(60)]],
    useDefaultColor: [true],
    primaryColor: [DEFAULT_COLOR]
  });
  current: Branding = { appName: '', primaryColor: '', logoUrl: '' };
  loading = true;
  loadError: string | null = null;
  saving = false;
  saveError: string | null = null;

  logoFile: File | null = null;
  logoPreview: string | null = null;
  logoError: string | null = null;
  removeLogo = false;

  ngOnInit(): void {
    this.form.controls['useDefaultColor'].valueChanges.subscribe(() => this.syncColorState());
    void this.load();
  }

  ngOnDestroy(): void {
    this.clearPreview();
  }

  get shownLogo(): string | null {
    if (this.logoPreview) {
      return this.logoPreview;
    }
    return this.removeLogo ? null : this.current.logoUrl || null;
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      this.apply(await this.settings.load());
    } catch (error) {
      console.error('Could not load the branding.', error);
      this.loadError = 'The branding could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  onLogoChosen(input: HTMLInputElement): void {
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.logoError = null;
    if (!file) {
      return;
    }
    const problem = logoProblem(file);
    if (problem) {
      this.logoError = problem;
      return;
    }
    this.clearPreview();
    this.logoFile = file;
    this.logoPreview = URL.createObjectURL(file);
    this.removeLogo = false;
  }

  clearLogo(): void {
    this.clearPreview();
    this.logoFile = null;
    this.logoError = null;
    this.removeLogo = !!this.current.logoUrl;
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
    const release = this.busy.start('Saving the branding...');
    try {
      const { appName, useDefaultColor, primaryColor } = this.form.getRawValue();
      const saved = await this.settings.save({
        appName: appName ?? '',
        primaryColor: useDefaultColor ? '' : primaryColor,
        logoFile: this.logoFile,
        removeLogo: this.removeLogo
      }, this.current);
      this.notifier.info('The branding was saved.');
      this.clearPreview();
      this.logoFile = null;
      this.removeLogo = false;
      this.apply(saved);
    } catch (error) {
      console.error('Saving the branding failed.', error);
      this.saveError = settingsErrorMessage(error);
    } finally {
      this.saving = false;
      release();
    }
  }

  private apply(branding: Branding): void {
    this.current = branding;
    this.form.reset({
      appName: branding.appName,
      useDefaultColor: !branding.primaryColor,
      primaryColor: branding.primaryColor || DEFAULT_COLOR
    });
    this.syncColorState();
  }

  /** The colour picker is switched off while the default colour is in use. */
  private syncColorState(): void {
    const picker = this.form.controls['primaryColor'];
    if (this.form.controls['useDefaultColor'].value) {
      picker.disable({ emitEvent: false });
    } else {
      picker.enable({ emitEvent: false });
    }
  }

  private clearPreview(): void {
    if (this.logoPreview) {
      URL.revokeObjectURL(this.logoPreview);
      this.logoPreview = null;
    }
  }
}
