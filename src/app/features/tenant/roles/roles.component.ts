import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { FormsModule, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { PermissionInfo, RoleRow, RolesService, roleErrorMessage } from './roles.service';

interface PermissionGroup {
  name: string;
  items: PermissionInfo[];
}

/**
 * Roles page: create, edit and delete the workspace's roles and choose what each one allows.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-roles',
  templateUrl: './roles.component.html',
  styleUrls: ['./roles.component.scss'],
  imports: [FormsModule, ReactiveFormsModule, DialogModule, FabActionsComponent, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
})
export class RolesComponent implements OnInit {
  private readonly roles = inject(RolesService);
  private readonly notifier = inject(Notifier);
  private readonly confirmDialog = inject(ConfirmService);
  private readonly auth = inject(AuthService);

  rows: RoleRow[] = [];
  groups: PermissionGroup[] = [];
  loading = true;
  loadError: string | null = null;

  /** The role being edited, or null when the form creates a new one. */
  editing: RoleRow | null = null;
  dialogOpen = false;
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(60)]],
    description: ['', [Validators.maxLength(300)]],
    maxDiscountPct: [0, [Validators.required, Validators.min(0), Validators.max(100)]]
  });
  selected = new Set<string>();
  saving = false;
  submitted = false;
  saveError: string | null = null;
  readonly deleting = new Set<string>();

  ngOnInit(): void {
    void this.load();
  }

  fieldError(name: 'name' | 'description' | 'maxDiscountPct'): string | null {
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
    if (control.hasError('min') || control.hasError('max')) {
      return 'Enter a percentage from 0 to 100.';
    }
    return null;
  }

  /** The discount limit only means something for a role that may give discounts. */
  get givesDiscounts(): boolean {
    return this.selected.has('discounts.apply');
  }

  /**
   * A permission can be switched on only by someone who holds it. A permission the role already has can always be
   * switched off. The locked Admin role cannot be edited at all.
   */
  canToggle(code: string): boolean {
    if (this.editing?.isSystem) {
      return false;
    }
    return this.auth.can(code) || this.selected.has(code);
  }

  isSelected(code: string): boolean {
    return this.selected.has(code);
  }

  toggle(code: string): void {
    const next = new Set(this.selected);
    if (next.has(code)) {
      next.delete(code);
    } else {
      next.add(code);
    }
    this.selected = next;
  }

  describe(role: RoleRow): string {
    return role.permissions.length === 0 ? 'No permissions' : `${role.permissions.length} of ${this.total} permissions`;
  }

  /** "Discounts up to 5%", or nothing for a role that cannot give discounts. */
  discountNote(role: RoleRow): string {
    if (role.isSystem || !role.permissions.includes('discounts.apply')) {
      return '';
    }
    return role.permissions.includes('discounts.override') ? 'Discounts: no limit' : `Discounts up to ${role.maxDiscountPct}%`;
  }

  get total(): number {
    return this.groups.reduce((sum, group) => sum + group.items.length, 0);
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      const [permissions, rows] = await Promise.all([this.roles.permissions(), this.roles.list()]);
      this.rows = rows;
      this.groups = this.groupPermissions(permissions);
    } catch (error) {
      console.error('Could not load roles.', error);
      this.loadError = 'Roles could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  openNew(): void {
    this.startNew();
    this.dialogOpen = true;
  }

  closeDialog(): void {
    this.dialogOpen = false;
    this.startNew();
  }

  edit(role: RoleRow): void {
    this.dialogOpen = true;
    this.editing = role;
    this.form.reset({ name: role.name, description: role.description, maxDiscountPct: role.maxDiscountPct });
    this.selected = new Set(role.permissions);
    this.saveError = null;
    this.submitted = false;
  }

  startNew(): void {
    this.editing = null;
    this.form.reset({ name: '', description: '', maxDiscountPct: 0 });
    this.selected = new Set();
    this.saveError = null;
    this.submitted = false;
  }

  async save(): Promise<void> {
    if (this.saving || this.editing?.isSystem) {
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
      const { name, description, maxDiscountPct } = this.form.value;
      const limit = this.givesDiscounts ? Math.round(Number(maxDiscountPct) * 100) / 100 : null;
      await this.roles.save(this.editing?.id ?? null, name.trim(), (description ?? '').trim(), [...this.selected], limit);
      this.notifier.info(this.editing ? `${name.trim()} was updated.` : `${name.trim()} was created.`);
      this.closeDialog();
      await this.load();
    } catch (error) {
      console.error('Saving the role failed.', error);
      this.saveError = roleErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  async remove(role: RoleRow): Promise<void> {
    if (this.deleting.has(role.id) || role.isSystem) {
      return;
    }
    const confirmed = await this.confirmDialog.ask({
      title: 'Delete this role?',
      message: `${role.name} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    });
    if (!confirmed) {
      return;
    }
    this.deleting.add(role.id);
    try {
      await this.roles.remove(role.id);
      this.notifier.info(`${role.name} was deleted.`);
      if (this.editing?.id === role.id) {
        this.startNew();
      }
      await this.load();
    } catch (error) {
      console.error('Deleting the role failed.', error);
      this.notifier.error(roleErrorMessage(error));
    } finally {
      this.deleting.delete(role.id);
    }
  }

  private groupPermissions(permissions: PermissionInfo[]): PermissionGroup[] {
    const groups: PermissionGroup[] = [];
    for (const permission of permissions) {
      const group = groups.find(entry => entry.name === permission.group);
      if (group) {
        group.items.push(permission);
      } else {
        groups.push({ name: permission.group, items: [permission] });
      }
    }
    return groups;
  }
}
