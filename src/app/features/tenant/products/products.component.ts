import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnDestroy, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { skip } from 'rxjs';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AbstractControl, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, ValidationErrors, Validators } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { Busy } from '../../../core/busy/busy.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { money, quantity, validationMessage } from '../../../core/validators';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { InfoTipComponent } from '../../../shared/info-tip/info-tip.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { UnitRow, UnitsService } from '../units/units.service';
import { ProductsService, VariantRow, productErrorMessage } from './products.service';
import { formatPlainMoney, formatQty, round2 } from '../billing/money';

const PAGE_SIZE = 25;

/** A sale price above the normal selling price is a typing mistake, so the form refuses it. Only checked while On sale is ticked. */
export function saleWithinSelling(group: AbstractControl): ValidationErrors | null {
  const sale = Number(group.get('salePrice')?.value);
  const selling = Number(group.get('sellingPrice')?.value);
  return group.get('onSale')?.value && sale > 0 && selling >= 0 && sale > selling ? { saleAboveSelling: true } : null;
}

/**
 * Products page: search the catalog, add and edit variants, switch them off, delete them, and import a sheet.
 * Everyone with products.view can read. The edit tools show only for people with products.manage.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-products',
  templateUrl: './products.component.html',
  styleUrls: ['./products.component.scss'],
  imports: [EmptyStateComponent, InfoTipComponent, ReactiveFormsModule, DialogModule, FabActionsComponent, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
})
export class ProductsComponent implements OnInit, OnDestroy {
  private readonly products = inject(ProductsService);
  private readonly unitsService = inject(UnitsService);
  private readonly notifier = inject(Notifier);
  private readonly busy = inject(Busy);
  private readonly confirmDialog = inject(ConfirmService);
  readonly auth = inject(AuthService);

  readonly pageSize = PAGE_SIZE;
  readonly qty = formatQty;
  readonly price = formatPlainMoney;
  rows: VariantRow[] = [];
  units: UnitRow[] = [];
  total = 0;
  offset = 0;
  /** The search box starts with ?q= from the address, which is how the search palette opens a filtered list. */
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  search = this.route?.snapshot.queryParamMap.get('q') ?? '';
  loading = true;
  loadError: string | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  editing: VariantRow | null = null;
  dialogOpen = false;
  importOpen = false;
  readonly form: UntypedFormGroup = inject(UntypedFormBuilder).group({
    productName: ['', [Validators.required, Validators.maxLength(200)]],
    localName: ['', [Validators.maxLength(200)]],
    code: ['', [Validators.maxLength(60)]],
    variantName: ['', [Validators.maxLength(200)]],
    unitId: ['', [Validators.required]],
    stock: [0, [Validators.required, Validators.min(0), quantity]],
    /** Not stored. What was paid for the opening stock as a whole, so the buy price per unit does not have to be worked out by hand. */
    totalPaid: [null, [Validators.min(0), money]],
    buyPrice: [0, [Validators.required, Validators.min(0), money]],
    wholesalePrice: [0, [Validators.required, Validators.min(0), money]],
    sellingPrice: [0, [Validators.required, Validators.min(0), money]],
    onSale: [false],
    salePrice: [0, [Validators.required, Validators.min(0), money]],
    taxRatePct: [0, [Validators.required, Validators.min(0), Validators.max(100)]],
    isActive: [true]
  }, { validators: saleWithinSelling });
  saving = false;
  submitted = false;
  saveError: string | null = null;
  readonly changing = new Set<string>();

  importing = false;
  importProblems: string[] = [];
  importMessage: string | null = null;

  get canManage(): boolean {
    return this.auth.can('products.manage');
  }
  get canSeeCost(): boolean {
    return this.auth.can('products.cost.view');
  }

  /** The symbol of the unit picked in the form, such as kg. Empty until units are loaded. */
  get unitSymbol(): string {
    return this.units.find(unit => unit.id === this.form.controls['unitId'].value)?.symbol ?? '';
  }
  /** Buy price per unit worked out from the total paid and the opening stock, or null when either is missing. */
  get derivedBuyPrice(): number | null {
    const total = this.form.controls['totalPaid'].value;
    const stock = Number(this.form.controls['stock'].value);
    if (total === null || total === undefined || String(total).trim() === '' || !(Number(total) >= 0) || !(stock > 0)) {
      return null;
    }
    return round2(Number(total) / stock);
  }
  /** Fills the buy price from the total paid. Called when the total or the opening stock changes. */
  applyTotalPaid(): void {
    const price = this.derivedBuyPrice;
    if (price !== null) {
      this.form.controls['buyPrice'].setValue(price);
    }
  }
  /** Typing a buy price by hand replaces the total, so the two fields never disagree. */
  clearTotalPaid(): void {
    this.form.controls['totalPaid'].setValue(null);
  }
  get from(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }

  get to(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }

  ngOnInit(): void {
    // The search palette can open this page again with another ?q=, and the page is reused.
    this.route?.queryParamMap.pipe(skip(1), takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      this.search = params.get('q') ?? '';
      this.offset = 0;
      void this.load();
    });
    void this.loadUnits();
    void this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  fieldError(name: string): string | null {
    const control = this.form.controls[name];
    if (!control.touched && !this.submitted) {
      return null;
    }
    if (control.hasError('required')) {
      return 'This field is required.';
    }
    if (control.hasError('min')) {
      return 'Cannot be negative.';
    }
    if (control.hasError('max')) {
      return 'Enter a percentage from 0 to 100.';
    }
    if (name === 'salePrice' && this.form.hasError('saleAboveSelling')) {
      return 'The sale price cannot be above the selling price.';
    }
    return validationMessage(control);
  }

  /**
   * Prices that are allowed but probably a slip: selling or sale price under the buy price. Shown as a note,
   * never blocks saving, because a shop may clear old stock at a loss. Hidden for people who cannot see cost.
   */
  get priceWarnings(): string[] {
    if (!this.canSeeCost) {
      return [];
    }
    const buy = Number(this.form.controls['buyPrice'].value);
    const selling = Number(this.form.controls['sellingPrice'].value);
    const sale = Number(this.form.controls['salePrice'].value);
    const warnings: string[] = [];
    if (buy > 0 && selling > 0 && selling < buy) {
      warnings.push('The selling price is below the buy price. Each sale will lose money.');
    }
    if (buy > 0 && this.form.controls['onSale'].value && sale > 0 && sale < buy) {
      warnings.push('The sale price is below the buy price. Each sale will lose money.');
    }
    return warnings;
  }

  onSearch(value: string): void {
    this.search = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.offset = 0;
      void this.load();
    }, 300);
  }

  async page(direction: 1 | -1): Promise<void> {
    const next = this.offset + direction * PAGE_SIZE;
    if (next < 0 || next >= this.total) {
      return;
    }
    this.offset = next;
    await this.load();
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      const page = await this.products.list(this.search, PAGE_SIZE, this.offset);
      if (page.rows.length === 0 && this.offset > 0) {
        this.offset = Math.max(0, this.offset - PAGE_SIZE);
        return await this.load();
      }
      this.rows = page.rows;
      this.total = page.total;
    } catch (error) {
      console.error('Could not load products.', error);
      this.loadError = 'Products could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  private async loadUnits(): Promise<void> {
    try {
      this.units = await this.unitsService.list();
      if (!this.form.value.unitId && this.units.length > 0) {
        this.form.patchValue({ unitId: this.units[0].id });
      }
    } catch (error) {
      console.error('Could not load units.', error);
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

  edit(row: VariantRow): void {
    this.dialogOpen = true;
    this.editing = row;
    this.form.reset({
      productName: row.productName, localName: row.localName, code: row.code, variantName: row.variantName,
      unitId: row.unitId, stock: row.stock, totalPaid: null, buyPrice: row.buyPrice ?? 0, wholesalePrice: row.wholesalePrice,
      sellingPrice: row.sellingPrice, onSale: row.onSale, salePrice: row.salePrice, taxRatePct: row.taxRatePct, isActive: row.isActive
    });
    // Stock of an existing variant is counted per location on the Stock page, so it is only shown here.
    this.form.controls['stock'].disable();
    this.saveError = null;
    this.submitted = false;
  }

  startNew(): void {
    this.editing = null;
    this.form.controls['stock'].enable();
    this.form.reset({
      productName: '', localName: '', code: '', variantName: '', unitId: this.units[0]?.id ?? '', stock: 0, totalPaid: null,
      buyPrice: 0, wholesalePrice: 0, sellingPrice: 0, onSale: false, salePrice: 0, taxRatePct: 0, isActive: true
    });
    this.saveError = null;
    this.submitted = false;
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
      await this.products.save({
        variantId: this.editing?.id ?? null,
        productName: value.productName.trim(),
        localName: (value.localName ?? '').trim(),
        code: (value.code ?? '').trim(),
        variantName: (value.variantName ?? '').trim(),
        unitId: value.unitId,
        stock: Number(value.stock),
        buyPrice: Number(value.buyPrice),
        wholesalePrice: Number(value.wholesalePrice),
        sellingPrice: Number(value.sellingPrice),
        onSale: !!value.onSale,
        salePrice: Number(value.salePrice),
        isActive: !!value.isActive,
        // A new variant starts at 0 percent, so only a rate above 0 needs storing. An edit stores only a changed rate.
        taxRatePct: this.editing
          ? (Number(value.taxRatePct) === this.editing.taxRatePct ? null : Number(value.taxRatePct))
          : (Number(value.taxRatePct) > 0 ? Number(value.taxRatePct) : null)
      });
      this.notifier.info(`${value.productName.trim()} was saved.`);
      this.closeDialog();
      await this.load();
    } catch (error) {
      console.error('Saving the product failed.', error);
      this.saveError = productErrorMessage(error);
    } finally {
      this.saving = false;
    }
  }

  async toggleActive(row: VariantRow): Promise<void> {
    if (this.changing.has(row.id)) {
      return;
    }
    const label = row.variantName ? `${row.productName} (${row.variantName})` : row.productName;
    const confirmed = await this.confirmDialog.ask(
      row.isActive
        ? { title: 'Deactivate this variant?', message: `${label} will no longer be shown to staff. You can activate it again at any time.`, confirmLabel: 'Deactivate' }
        : { title: 'Activate this variant?', message: `${label} will be shown to staff again.`, confirmLabel: 'Activate' }
    );
    if (!confirmed) {
      return;
    }
    this.changing.add(row.id);
    try {
      await this.products.setActive(row.id, !row.isActive);
      row.isActive = !row.isActive;
    } catch (error) {
      console.error('Status change failed.', error);
      this.notifier.error(productErrorMessage(error, 'The change could not be saved. Try again.'));
    } finally {
      this.changing.delete(row.id);
    }
  }

  async remove(row: VariantRow): Promise<void> {
    if (this.changing.has(row.id)) {
      return;
    }
    const label = row.variantName ? `${row.productName} (${row.variantName})` : row.productName;
    const confirmed = await this.confirmDialog.ask({
      title: 'Delete this variant?',
      message: `${label} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    });
    if (!confirmed) {
      return;
    }
    this.changing.add(row.id);
    try {
      await this.products.remove(row.id);
      this.notifier.info(`${label} was deleted.`);
      if (this.editing?.id === row.id) {
        this.startNew();
      }
      await this.load();
    } catch (error) {
      console.error('Deleting the variant failed.', error);
      this.notifier.error(productErrorMessage(error, 'The variant could not be deleted. Try again.'));
    } finally {
      this.changing.delete(row.id);
    }
  }

  async downloadTemplate(): Promise<void> {
    try {
      await this.products.downloadTemplate();
    } catch (error) {
      console.error('Could not build the template.', error);
      this.notifier.error('The template could not be created. Try again.');
    }
  }

  async onFileChosen(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.importing) {
      return;
    }
    this.importing = true;
    const release = this.busy.start('Importing the file...');
    this.importProblems = [];
    this.importMessage = null;
    try {
      const parsed = await this.products.readFile(file);
      if (parsed.problems.length > 0) {
        this.importProblems = parsed.problems;
        return;
      }
      const saved = await this.products.importRows(parsed.rows);
      this.importMessage = `${saved} ${saved === 1 ? 'variant was' : 'variants were'} imported from ${file.name}.`;
      await this.load();
    } catch (error) {
      console.error('Import failed.', error);
      this.importProblems = [productErrorMessage(error, 'The file could not be imported. Nothing was saved.')];
    } finally {
      this.importing = false;
      release();
    }
  }
}
