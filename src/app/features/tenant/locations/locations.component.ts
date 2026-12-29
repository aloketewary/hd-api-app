import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { InventoryService, LocationKind, LocationRow, inventoryErrorMessage } from '../inventory/inventory.service';

/**
 * The stores and warehouses of the workspace. Anyone with stock access can read the list, and people with
 * locations.manage add, rename and deactivate. A location that still holds stock cannot be deactivated.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-locations',
  templateUrl: './locations.component.html',
  styleUrls: ['./locations.component.scss'],
  imports: [EmptyStateComponent, ReactiveFormsModule, DialogModule, FabActionsComponent, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
})
export class LocationsComponent implements OnInit {
  private readonly inventory = inject(InventoryService);
  private readonly notifier = inject(Notifier);
  private readonly confirmDialog = inject(ConfirmService);
  readonly auth = inject(AuthService);

  readonly kinds: { label: string; value: LocationKind }[] = [
    { label: 'Store', value: 'store' },
    { label: 'Warehouse', value: 'warehouse' }
  ];
  rows: LocationRow[] = [];
  loading = true;
  loadError: string | null = null;
  dialogOpen = false;
  editing: LocationRow | null = null;
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    kind: ['store', [Validators.required]],
    address: ['', [Validators.maxLength(300)]],
    city: ['', [Validators.maxLength(100)]],
    isActive: [true],
    billPrefix: ['', [Validators.pattern(/^[A-Za-z0-9]{0,6}$/)]]
  });
  saving = false;
  submitted = false;
  saveError: string | null = null;
  readonly changing = new Set<string>();

  get canManage(): boolean {
    return this.auth.can('locations.manage');
  }

  ngOnInit(): void {
    void this.load();
  }

  kindLabel(kind: LocationKind): string {
    return kind === 'warehouse' ? 'Warehouse' : 'Store';
  }

  place(row: LocationRow): string {
    return [row.address, row.city].filter(Boolean).join(', ');
  }

  fieldError(name: 'name' | 'address' | 'city' | 'billPrefix'): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('pattern')) {
      return 'Use 1 to 6 letters or digits, for example MS.';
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
      this.rows = await this.inventory.listLocations();
    } catch (error) {
      console.error('Could not load locations.', error);
      this.loadError = 'Locations could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  openNew(): void {
    this.editing = null;
    this.form.reset({ name: '', kind: 'store', address: '', city: '', isActive: true, billPrefix: '' });
    this.openDialog();
  }

  openEdit(row: LocationRow): void {
    this.editing = row;
    this.form.reset({ name: row.name, kind: row.kind, address: row.address, city: row.city, isActive: row.isActive, billPrefix: row.billPrefix ?? '' });
    this.openDialog();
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
      const request = {
        name: String(value.name).trim(),
        kind: value.kind as LocationKind,
        address: String(value.address ?? '').trim(),
        city: String(value.city ?? '').trim(),
        isActive: !!value.isActive
      };
      const prefix = String(value.billPrefix ?? '').trim().toUpperCase();
      let message = `${request.name} was saved.`;
      if (this.editing) {
        await this.inventory.updateLocation(this.editing.id, request);
        if (prefix !== '' && prefix !== (this.editing.billPrefix ?? '')) {
          const result = await this.inventory.setBillPrefix(this.editing.id, prefix);
          message = result.startsNextYear
            ? `${request.name} was saved. Bills already numbered this year keep ${this.editing.billPrefix}; ${result.prefix} starts with the next financial year.`
            : `${request.name} was saved. New bills start with ${result.prefix}.`;
        }
      } else {
        await this.inventory.createLocation(request);
      }
      this.notifier.info(message);
      this.dialogOpen = false;
      await this.load();
    } catch (error) {
      console.error('Saving the location failed.', error);
      this.saveError = inventoryErrorMessage(error, 'The location could not be saved. Try again.');
    } finally {
      this.saving = false;
    }
  }

  /** Asks first, then switches the location on or off. */
  async toggleActive(row: LocationRow): Promise<void> {
    if (this.changing.has(row.id)) {
      return;
    }
    const confirmed = await this.confirmDialog.ask(
      row.isActive
        ? { title: 'Deactivate this location?', message: `${row.name} will take no new stock. You can activate it again at any time.`, confirmLabel: 'Deactivate' }
        : { title: 'Activate this location?', message: `${row.name} will take new stock again.`, confirmLabel: 'Activate' }
    );
    if (confirmed) {
      await this.setActive(row, !row.isActive);
    }
  }

  async setActive(row: LocationRow, isActive: boolean): Promise<void> {
    if (this.changing.has(row.id)) {
      return;
    }
    this.changing.add(row.id);
    try {
      await this.inventory.updateLocation(row.id, { name: row.name, kind: row.kind, address: row.address, city: row.city, isActive });
      row.isActive = isActive;
      this.rows = [...this.rows];
      this.notifier.info(isActive ? `${row.name} is active again.` : `${row.name} is deactivated.`);
    } catch (error) {
      console.error('Status change failed.', error);
      this.notifier.error(inventoryErrorMessage(error, 'The location could not be changed. Try again.'));
    } finally {
      this.changing.delete(row.id);
    }
  }

  private openDialog(): void {
    this.submitted = false;
    this.saveError = null;
    this.dialogOpen = true;
  }
}
