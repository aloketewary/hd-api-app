import { ChangeDetectionStrategy, Component, effect, inject, model, output } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { Busy } from '../../../core/busy/busy.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { trimmedEmail, validationMessage } from '../../../core/validators';
import { PlatformService } from '../platform.service';

/** Dialog where a super admin invites a new platform admin by email. Emits `created` after the invitation is sent. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-add-platform-admin-dialog',
  templateUrl: './add-platform-admin-dialog.component.html',
  styleUrls: ['./add-platform-admin-dialog.component.scss'],
  imports: [ReactiveFormsModule, DialogModule, ...UI]
})
export class AddPlatformAdminDialogComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly platform = inject(PlatformService);
  private readonly notifier = inject(Notifier);
  private readonly busy = inject(Busy);

  readonly visible = model(false);
  readonly created = output<void>();

  readonly roleOptions = [
    { label: 'Admin: can use the dashboard', value: false },
    { label: 'Super admin: can also add and remove admins', value: true }
  ];
  readonly form = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, trimmedEmail, Validators.maxLength(254)]],
    isSuper: [false]
  });

  saving = false;
  submitted = false;
  error: string | null = null;

  constructor() {
    // A dialog opened again starts from an empty form.
    effect(() => {
      if (this.visible()) {
        this.form.reset({ email: '', isSuper: false });
        this.submitted = false;
        this.error = null;
      }
    });
  }

  emailError(): string | null {
    const control = this.form.controls.email;
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address.';
    }
    return validationMessage(control);
  }

  async submit(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.submitted = true;
    this.error = null;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, isSuper } = this.form.getRawValue();
    this.saving = true;
    const release = this.busy.start('Inviting the platform admin...');
    try {
      await this.platform.createAdmin(email.trim(), isSuper);
      this.notifier.info(`Invitation sent to ${email.trim()}.`);
      this.visible.set(false);
      this.created.emit();
    } catch (error) {
      this.error = (error as { message?: string })?.message || 'The platform admin could not be added. Try again.';
    } finally {
      this.saving = false;
      release();
    }
  }
}
