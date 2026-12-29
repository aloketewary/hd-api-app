import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { UnitRow, UnitsService, unitErrorMessage } from './units.service';

/**
 * Units page: the units of measure products are sold in, such as piece, metre, or kilogram (1000 grams).
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-units',
  templateUrl: './units.component.html',
  styleUrls: ['./units.component.scss'],
  imports: [EmptyStateComponent, ReactiveFormsModule, DialogModule, FabActionsComponent, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
})
export class UnitsComponent implements OnInit {
  private readonly units = inject(UnitsService);
  private readonly notifier = inject(Notifier);
  private readonly confirmDialog = inject(ConfirmService);
  readonly auth = inject(AuthService);

  rows: UnitRow[] = [];
  loading = true;
  loadError: string | null = null;

  editing: UnitRow | null = null;
  dialogOpen = false;
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(60)]],
    symbol: ['', [Validators.required, Validators.maxLength(12)]],
    localName: ['', [Validators.maxLength(60)]],
    baseUnitId: [null],
    factor: [null]
  });
  saving = false;
  submitted = false;
  saveError: string | null = null;
  readonly deleting = new Set<string>();

  get canManage(): boolean {
    return this.auth.can('products.manage');
  }

  /** Units a new or edited unit may be defined against: any other unit. */
  get baseOptions(): UnitRow[] {
    return this.rows.filter(unit => unit.id !== this.editing?.id);
  }

  ngOnInit(): void {
    void this.load();
  }

  definition(unit: UnitRow): string {
    if (!unit.baseUnitId || unit.factor === null) {
      return '';
    }
    const base = this.rows.find(row => row.id === unit.baseUnitId);
    return base ? `1 ${unit.symbol} = ${unit.factor} ${base.symbol}` : '';
  }

  fieldError(name: 'name' | 'symbol' | 'localName' | 'factor'): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (name === 'factor') {
      const base = this.form.value.baseUnitId;
      const factor = this.form.value.factor;
      if (base && !(Number(factor) > 0)) {
        return 'Enter a factor above zero.';
      }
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
      this.rows = await this.units.list();
    } catch (error) {
      console.error('Could not load units.', error);
      this.loadError = 'Units could not be loaded. Try again.';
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

  edit(unit: UnitRow): void {
    this.dialogOpen = true;
    this.editing = unit;
    this.form.reset({ name: unit.name, symbol: unit.symbol, localName: unit.localName ?? '', baseUnitId: unit.baseUnitId, factor: unit.factor });
    this.saveError = null;
    this.submitted = false;
  }

  startNew(): void {
    this.editing = null;
    this.form.reset({ name: '', symbol: '', localName: '', baseUnitId: null, factor: null });
    this.saveError = null;
    this.submitted = false;
  }

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.submitted = true;
    this.saveError = null;
    this.form.markAllAsTouched();
    if (this.form.invalid || this.fieldError('factor')) {
      return;
    }
    this.saving = true;
    try {
      const { name, symbol, localName, baseUnitId, factor } = this.form.value;
      const request = {
        name: name.trim(),
        symbol: symbol.trim(),
        localName: (localName ?? '').trim() || null,
        baseUnitId: baseUnitId || null,
        factor: baseUnitId ? Number(factor) : null
      };
      if (this.editing) {
        await this.units.update(this.editing.id, request);
      } else {
        await this.units.create(request);
      }
      this.notifier.info(`${request.name} was saved.`);
      this.closeDialog();
      await this.load();
    } catch (error) {
      console.error('Saving the unit failed.', error);
      this.saveError = unitErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  async remove(unit: UnitRow): Promise<void> {
    if (this.deleting.has(unit.id)) {
      return;
    }
    const confirmed = await this.confirmDialog.ask({
      title: 'Delete this unit?',
      message: `${unit.name} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    });
    if (!confirmed) {
      return;
    }
    this.deleting.add(unit.id);
    try {
      await this.units.remove(unit.id);
      this.notifier.info(`${unit.name} was deleted.`);
      if (this.editing?.id === unit.id) {
        this.startNew();
      }
      await this.load();
    } catch (error) {
      console.error('Deleting the unit failed.', error);
      this.notifier.error(unitErrorMessage(error));
    } finally {
      this.deleting.delete(unit.id);
    }
  }
}
