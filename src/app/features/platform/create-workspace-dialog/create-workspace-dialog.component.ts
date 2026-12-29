import { ChangeDetectionStrategy, Component, effect, inject, model, output } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { environment } from 'src/environments/environment';
import { Busy } from '../../../core/busy/busy.service';
import { Notifier } from '../../../core/notifier.service';
import { isValidTenantSlug, normalizeTenantSlug, suggestTenantSlug } from '../../../core/tenant/tenant-slug';
import { UI } from '../../../core/ui';
import { trimmedEmail } from '../../../core/validators';
import { PlatformService } from '../platform.service';

export function validWorkspaceAddress(control: AbstractControl): ValidationErrors | null {
  const value = normalizeTenantSlug(control.value);
  // An empty address is reported by the required validator instead.
  if (!value) {
    return null;
  }
  return isValidTenantSlug(value) ? null : { slugInvalid: true };
}

type FieldName = 'name' | 'slug' | 'adminFullName' | 'adminEmail';

/**
 * Dialog that creates a workspace and invites its admin. Emits `created` after the workspace exists.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-create-workspace-dialog',
  templateUrl: './create-workspace-dialog.component.html',
  styleUrls: ['./create-workspace-dialog.component.scss'],
  imports: [ReactiveFormsModule, DialogModule, ...UI]
})
export class CreateWorkspaceDialogComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly platform = inject(PlatformService);
  private readonly notifier = inject(Notifier);
  private readonly busy = inject(Busy);

  readonly visible = model(false);
  readonly created = output<void>();

  readonly baseUrl = environment.APP_BASE_URL;
  readonly form = this.formBuilder.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    slug: ['', [Validators.required, validWorkspaceAddress]],
    adminFullName: ['', [Validators.required, Validators.maxLength(200)]],
    adminEmail: ['', [Validators.required, trimmedEmail]]
  });

  creating = false;
  submitted = false;
  createError: string | null = null;
  private slugEdited = false;

  constructor() {
    this.form.controls.name.valueChanges.subscribe(name => {
      if (!this.slugEdited) {
        this.form.controls.slug.setValue(suggestTenantSlug(name), { emitEvent: false });
      }
    });
    // A dialog opened again starts from an empty form.
    effect(() => {
      if (this.visible()) {
        this.reset();
      }
    });
  }

  get slug(): string {
    return normalizeTenantSlug(this.form.controls.slug.value);
  }

  onSlugInput(): void {
    this.slugEdited = true;
  }

  fieldError(name: FieldName): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    if (control.hasError('slugInvalid')) {
      return 'Use 3 to 40 lowercase letters, numbers and single hyphens. Some words are reserved.';
    }
    if (control.hasError('slugTaken')) {
      return 'This address is already used. Choose another.';
    }
    if (control.hasError('maxlength')) {
      return 'Use 200 characters at most.';
    }
    return null;
  }

  async submit(): Promise<void> {
    if (this.creating) {
      return;
    }
    this.submitted = true;
    this.createError = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.creating = true;
    const release = this.busy.start('Creating the workspace and sending the invitation...');
    try {
      const { name, adminFullName, adminEmail } = this.form.getRawValue();
      await this.platform.createTenant({
        name: name.trim(),
        slug: this.slug,
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim()
      });
      this.notifier.info(`Workspace created. An invitation was sent to ${adminEmail.trim()}.`);
      this.visible.set(false);
      this.created.emit();
    } catch (error) {
      const message = (error as { message?: string })?.message || 'The workspace could not be created. Try again.';
      if (/address is already used/i.test(message)) {
        this.form.controls.slug.setErrors({ slugTaken: true });
        this.form.controls.slug.markAsTouched();
      } else {
        this.createError = message;
      }
    } finally {
      this.creating = false;
      release();
    }
  }

  private reset(): void {
    this.form.reset({ name: '', slug: '', adminFullName: '', adminEmail: '' });
    this.slugEdited = false;
    this.submitted = false;
    this.createError = null;
  }
}
