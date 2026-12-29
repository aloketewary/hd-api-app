import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { MultiSelectModule } from '@openng/optimus-ui/multiselect';
import { FormsModule, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Busy } from '../../../core/busy/busy.service';
import { Notifier } from '../../../core/notifier.service';
import { LocationContext, LocationOption } from '../../../core/tenant/location-context.service';
import { UI } from '../../../core/ui';
import { trimmedEmail } from '../../../core/validators';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { avatarHue, initials } from '../../platform/platform-stats';
import { changeErrorMessage, locationErrorMessage, RoleOption, TenantUser, UsersService } from './users.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

/**
 * People page: list the workspace's people, invite new ones, change roles, disable and enable.
 * Which roles a person may give is decided by the database: nobody can give a role with more access than their own.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-users',
  templateUrl: './users.component.html',
  styleUrls: ['./users.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FabActionsComponent, DialogModule, MultiSelectModule, NgTemplateOutlet, FormsModule, ReactiveFormsModule, PlatformPageHeaderComponent, ...UI]
})
export class UsersComponent implements OnInit {
  private readonly users = inject(UsersService);
  private readonly notifier = inject(Notifier);
  private readonly busy = inject(Busy);
  private readonly confirmDialog = inject(ConfirmService);
  readonly locationContext = inject(LocationContext);
  readonly auth = inject(AuthService);

  readonly initials = initials;
  readonly hue = avatarHue;
  rows: TenantUser[] = [];
  roles: RoleOption[] = [];
  loading = true;
  loadError: string | null = null;

  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    fullName: ['', [Validators.required, Validators.maxLength(200)]],
    email: ['', [Validators.required, trimmedEmail]],
    roleId: ['', [Validators.required]]
  });
  readonly scopeOptions: { value: 'all' | 'chosen'; label: string }[] = [
    { value: 'all', label: 'All locations' },
    { value: 'chosen', label: 'Chosen locations' }
  ];
  /** The location choice in whichever dialog is open: invite, or change a person's locations. */
  scope: 'all' | 'chosen' = 'chosen';
  chosenIds: string[] = [];
  locationsDialogOpen = false;
  locationsFor: TenantUser | null = null;
  savingLocations = false;
  locationsError: string | null = null;
  dialogOpen = false;
  creating = false;
  submitted = false;
  createError: string | null = null;
  /** Ids whose change is in flight, so a double click cannot send two requests. */
  readonly changing = new Set<string>();

  ngOnInit(): void {
    void this.load();
  }

  /** The locations the signed-in person may give. The list from the database holds only the ones they can use. */
  get locations(): LocationOption[] {
    return this.locationContext.locations();
  }
  /** Only someone with every location may hand out every location. */
  get canGrantAll(): boolean {
    const me = this.rows.find(row => this.isSelf(row));
    return me ? me.allLocations : false;
  }
  /** One location in the workspace leaves nothing to choose. */
  get showScope(): boolean {
    return this.locations.length > 1;
  }
  /** Admin is the role that sees everything, so it is never limited to some locations. */
  roleIsAdmin(roleId: string): boolean {
    return this.roles.some(role => role.id === roleId && role.isSystem);
  }
  get scopeProblem(): string | null {
    return this.showScope && this.scope === 'chosen' && this.chosenIds.length === 0 ? 'Choose at least one location.' : null;
  }
  /** What to show in the Locations column. */
  locationsLabel(user: TenantUser): string {
    if (user.allLocations) {
      return 'All locations';
    }
    const names = this.locations.filter(location => user.locationIds.includes(location.id)).map(location => location.name);
    return names.length > 0 ? names.join(', ') : 'No locations';
  }
  private startScope(user: TenantUser | null): void {
    if (user) {
      this.scope = user.allLocations ? 'all' : 'chosen';
      this.chosenIds = [...user.locationIds];
    } else {
      // A new person starts at the location the inviter is working at, which is one store for most staff.
      this.scope = this.canGrantAll && !this.showScope ? 'all' : 'chosen';
      const here = this.locationContext.selectedId();
      this.chosenIds = here ? [here] : [];
    }
  }
  roleDescription(roleId: string): string {
    return this.roles.find(role => role.id === roleId)?.description ?? '';
  }

  roleName(roleId: string): string {
    return this.roles.find(role => role.id === roleId)?.name ?? '';
  }

  /** The role pre-selected for a new user: Warehouse, a starting role with no cost or money access, else the last one in the list. */
  private defaultRoleId(): string {
    return (this.roles.find(role => role.name === 'Warehouse') ?? this.roles[this.roles.length - 1])?.id ?? '';
  }

  openNew(): void {
    this.resetForm();
    this.startScope(null);
    this.dialogOpen = true;
  }

  closeDialog(): void {
    this.dialogOpen = false;
    this.resetForm();
  }

  resetForm(): void {
    this.form.reset({ fullName: '', email: '', roleId: this.defaultRoleId() });
    this.submitted = false;
    this.createError = null;
  }

  fieldError(name: 'fullName' | 'email'): string | null {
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
    if (control.hasError('maxlength')) {
      return 'Use 200 characters at most.';
    }
    return null;
  }

  isSelf(user: TenantUser): boolean {
    return user.id === this.auth.profile()?.id;
  }

  /** An admin cannot be disabled while they hold the Admin role: change their role first. */
  isAdmin(user: TenantUser): boolean {
    return this.roles.some(role => role.id === user.roleId && role.isSystem);
  }

  disableHint(user: TenantUser): string | null {
    return user.enabled && this.isAdmin(user) && !this.isSelf(user)
      ? 'Change this admin\'s role first, then you can disable them.'
      : null;
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      const [rows, roles] = await Promise.all([this.users.list(), this.users.roles(), this.locationContext.load()]);
      this.rows = rows;
      this.roles = roles;
      if (!this.form.value.roleId) {
        this.form.patchValue({ roleId: this.defaultRoleId() });
      }
    } catch (error) {
      console.error('Could not load users.', error);
      this.loadError = 'Users could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  async create(): Promise<void> {
    if (this.creating) {
      return;
    }
    this.submitted = true;
    this.createError = null;
    if (this.form.invalid || (!this.roleIsAdmin(this.form.value.roleId) && this.scopeProblem)) {
      this.form.markAllAsTouched();
      return;
    }
    this.creating = true;
    const release = this.busy.start('Adding the user and sending the invitation...');
    try {
      const { fullName, email, roleId } = this.form.value;
      await this.users.create({ fullName: fullName.trim(), email: email.trim(), roleId, ...this.locationRequest(roleId) });
      this.notifier.info(`Invitation sent to ${email.trim()}.`);
      this.closeDialog();
      await this.load();
    } catch (error) {
      this.createError = (error as { message?: string })?.message || 'The user could not be created. Try again.';
    } finally {
      this.creating = false;
      release();
    }
  }

  /**
   * What to send for the locations of a new person. Nothing when there is no choice to make, so the database gives them the
   * inviter's own locations. Admin always gets every location.
   */
  private locationRequest(roleId: string): { allLocations?: boolean; locationIds?: string[] } {
    if (this.roleIsAdmin(roleId) && this.canGrantAll) {
      return { allLocations: true };
    }
    if (!this.showScope) {
      return {};
    }
    return this.scope === 'all' ? { allLocations: true } : { allLocations: false, locationIds: this.chosenIds };
  }

  openLocations(user: TenantUser): void {
    this.locationsFor = user;
    this.locationsError = null;
    this.submitted = false;
    this.startScope(user);
    this.locationsDialogOpen = true;
  }

  closeLocations(): void {
    this.locationsDialogOpen = false;
    this.locationsFor = null;
  }

  async saveLocations(): Promise<void> {
    const user = this.locationsFor;
    if (!user || this.savingLocations) {
      return;
    }
    this.submitted = true;
    this.locationsError = null;
    if (this.scopeProblem) {
      return;
    }
    this.savingLocations = true;
    try {
      const all = !this.showScope ? user.allLocations : this.scope === 'all';
      await this.users.setLocations(user.id, all, this.chosenIds);
      user.allLocations = all;
      user.locationIds = all ? [] : [...this.chosenIds];
      this.rows = [...this.rows];
      this.notifier.info(`${user.fullName} can use ${this.locationsLabel(user)}.`);
      this.closeLocations();
    } catch (error) {
      console.error('Location change failed.', error);
      this.locationsError = locationErrorMessage(error);
    } finally {
      this.savingLocations = false;
    }
  }

  async changeRole(user: TenantUser, roleId: string): Promise<void> {
    if (roleId === user.roleId || this.changing.has(user.id)) {
      return;
    }
    const previous = user.roleId;
    this.changing.add(user.id);
    try {
      await this.users.setRole(user.id, roleId);
      user.roleId = roleId;
    } catch (error) {
      console.error('Role change failed.', error);
      user.roleId = previous;
      this.rows = [...this.rows];
      this.notifier.error(changeErrorMessage(error));
    } finally {
      this.changing.delete(user.id);
    }
  }

  /** Asks first, then switches the person's sign-in on or off. */
  async confirmToggle(user: TenantUser): Promise<void> {
    if (this.changing.has(user.id)) {
      return;
    }
    const confirmed = await this.confirmDialog.ask(
      user.enabled
        ? { title: 'Disable this person?', message: `${user.fullName} will no longer be able to sign in. Their bills and history stay. You can enable them again at any time.`, confirmLabel: 'Disable', danger: true }
        : { title: 'Enable this person?', message: `${user.fullName} will be able to sign in again.`, confirmLabel: 'Enable' }
    );
    if (confirmed) {
      await this.toggleEnabled(user);
    }
  }

  async toggleEnabled(user: TenantUser): Promise<void> {
    if (this.changing.has(user.id)) {
      return;
    }
    this.changing.add(user.id);
    try {
      await this.users.setEnabled(user.id, !user.enabled);
      user.enabled = !user.enabled;
      this.notifier.info(user.enabled ? `${user.fullName} can sign in again.` : `${user.fullName} can no longer sign in.`);
    } catch (error) {
      console.error('Status change failed.', error);
      this.notifier.error(changeErrorMessage(error));
    } finally {
      this.changing.delete(user.id);
    }
  }
}
