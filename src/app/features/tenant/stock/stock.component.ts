import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import {
  InventoryService,
  LocationRow,
  StockRow,
  StockSummary,
  formatQuantity,
  inventoryErrorMessage
} from '../inventory/inventory.service';
import { STOCK_FILTERS, StockFilterStatus, countError, levelError, statusFromParam, statusReason, statusText } from './stock-view';

const PAGE_SIZE = 25;
const ALL_LOCATIONS = '';

/**
 * Stock page: how much of each item every store and warehouse holds, what needs restocking, and the two changes
 * the database supports today, a count (set the quantity held here) and a move between locations.
 * Anyone with stock.view can read. Counting and moving need stock.manage.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-stock',
  templateUrl: './stock.component.html',
  styleUrls: ['./stock.component.scss'],
  imports: [FormsModule, ReactiveFormsModule, DialogModule, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
})
export class StockComponent implements OnInit, OnDestroy {
  private readonly inventory = inject(InventoryService);
  private readonly notifier = inject(Notifier);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(UntypedFormBuilder);
  readonly auth = inject(AuthService);
  readonly filters = STOCK_FILTERS;
  readonly allLocations = ALL_LOCATIONS;
  readonly statusLabel = statusText;
  readonly statusNote = statusReason;
  readonly quantity = formatQuantity;

  locations: LocationRow[] = [];
  /** The location filter's options: "All locations" first, then every location. */
  locationOptions: { id: string; name: string }[] = [{ id: ALL_LOCATIONS, name: 'All locations' }];
  summary: StockSummary | null = null;
  summaryError = false;

  rows: StockRow[] = [];
  total = 0;
  offset = 0;
  search = '';
  locationId = ALL_LOCATIONS;
  status: StockFilterStatus = 'all';
  loading = true;
  loadError: string | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  countRow: StockRow | null = null;
  countOpen = false;
  countSaving = false;
  countSubmitted = false;
  countFailure: string | null = null;
  readonly countForm: UntypedFormGroup = this.fb.group({
    quantity: [0],
    reorderLevel: [0],
    note: ['', [Validators.maxLength(300)]]
  });

  moveRow: StockRow | null = null;
  moveOpen = false;
  moveSaving = false;
  moveSubmitted = false;
  moveFailure: string | null = null;
  readonly moveForm: UntypedFormGroup = this.fb.group({
    toLocationId: [''],
    quantity: [null],
    note: ['', [Validators.maxLength(300)]]
  });

  /** One line under the title: what the workspace holds, and that problem rows come first. */
  get intro(): string {
    const counts = this.summary
      ? `${this.summary.variants} ${this.summary.variants === 1 ? 'item' : 'items'} in ${this.summary.locations} ${this.summary.locations === 1 ? 'location' : 'locations'}. `
      : '';
    return `${counts}Rows that need attention are listed first.`;
  }

  get canManage(): boolean {
    return this.auth.can('stock.manage');
  }

  /** Locations a move may go to: every active location except the one the row is leaving. */
  get moveTargets(): LocationRow[] {
    return this.locations.filter(location => location.isActive && location.id !== this.moveRow?.locationId);
  }

  get from(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }

  get to(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }

  get filtersApplied(): boolean {
    return this.search.trim() !== '' || this.locationId !== ALL_LOCATIONS || this.status !== 'all';
  }

  ngOnInit(): void {
    this.status = statusFromParam(this.route.snapshot.queryParamMap.get('status'));
    void this.loadLocations();
    void this.loadSummary();
    void this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  onSearch(value: string): void {
    this.search = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilters(), 300);
  }

  setStatus(status: StockFilterStatus): void {
    if (this.status === status) {
      return;
    }
    this.status = status;
    this.applyFilters();
  }

  setLocation(value: string): void {
    this.locationId = value;
    this.applyFilters();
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
      const page = await this.inventory.listStock({
        search: this.search,
        locationId: this.locationId === ALL_LOCATIONS ? null : this.locationId,
        status: this.status,
        limit: PAGE_SIZE,
        offset: this.offset
      });
      if (page.rows.length === 0 && this.offset > 0) {
        this.offset = Math.max(0, this.offset - PAGE_SIZE);
        return await this.load();
      }
      this.rows = page.rows;
      this.total = page.total;
    } catch (error) {
      console.error('Could not load stock.', error);
      this.loadError = 'Stock could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  openCount(row: StockRow): void {
    this.countRow = row;
    this.countSubmitted = false;
    this.countFailure = null;
    this.countForm.reset({ quantity: row.quantity, reorderLevel: row.reorderLevel, note: '' });
    this.countOpen = true;
  }

  /** Error under the counted quantity, shown once the form was submitted. */
  countQuantityError(): string | null {
    return countError(this.countForm.controls['quantity'].value);
  }

  /** Error under the reorder level, shown once the form was submitted. */
  countLevelError(): string | null {
    return levelError(this.countForm.controls['reorderLevel'].value);
  }

  async saveCount(): Promise<void> {
    if (this.countSaving || !this.countRow) {
      return;
    }
    this.countSubmitted = true;
    this.countFailure = null;
    if (this.countQuantityError() || this.countLevelError()) {
      return;
    }
    const row = this.countRow;
    const value = this.countForm.getRawValue();
    this.countSaving = true;
    try {
      await this.inventory.setStock(row.variantId, row.locationId, Number(value.quantity), Number(value.reorderLevel),
        String(value.note ?? '').trim());
      this.notifier.info(`${this.itemName(row)} at ${row.locationName} was counted.`);
      this.countOpen = false;
      await Promise.all([this.load(), this.loadSummary()]);
    } catch (error) {
      console.error('Counting stock failed.', error);
      this.countFailure = inventoryErrorMessage(error, 'The count could not be saved. Try again.');
    } finally {
      this.countSaving = false;
    }
  }

  openMove(row: StockRow): void {
    this.moveRow = row;
    this.moveSubmitted = false;
    this.moveFailure = null;
    this.moveForm.reset({ toLocationId: '', quantity: null, note: '' });
    this.moveOpen = true;
  }

  /** Error under the quantity to move. Checked against the stock held at the source location. */
  moveQuantityError(): string | null {
    const value = this.moveForm.controls['quantity'].value;
    if (value === null || value === undefined || String(value).trim() === '') {
      return 'Enter the quantity to move.';
    }
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return 'Enter a number.';
    }
    if (number <= 0) {
      return 'Enter a quantity above zero.';
    }
    if (this.moveRow && number > this.moveRow.quantity) {
      return `Only ${formatQuantity(this.moveRow.quantity)} ${this.moveRow.unitSymbol} here.`;
    }
    return null;
  }

  async saveMove(): Promise<void> {
    if (this.moveSaving || !this.moveRow) {
      return;
    }
    this.moveSubmitted = true;
    this.moveFailure = null;
    const value = this.moveForm.getRawValue();
    if (!value.toLocationId || this.moveQuantityError()) {
      return;
    }
    const row = this.moveRow;
    const target = this.locations.find(location => location.id === value.toLocationId);
    this.moveSaving = true;
    try {
      await this.inventory.transferStock(row.variantId, row.locationId, String(value.toLocationId), Number(value.quantity),
        String(value.note ?? '').trim());
      this.notifier.info(`${formatQuantity(Number(value.quantity))} ${row.unitSymbol} moved to ${target?.name ?? 'the other location'}.`);
      this.moveOpen = false;
      await Promise.all([this.load(), this.loadSummary()]);
    } catch (error) {
      console.error('Moving stock failed.', error);
      this.moveFailure = inventoryErrorMessage(error, 'The move could not be saved. Try again.');
    } finally {
      this.moveSaving = false;
    }
  }

  /** The product name with its variant, such as "Hex bolt M8 x 40 mm". A variant without a name shows the product only. */
  itemName(row: StockRow): string {
    return row.variantName ? `${row.productName} ${row.variantName}` : row.productName;
  }

  /** Counts in the summary cards. Failing to load them leaves the table usable. */
  private async loadSummary(): Promise<void> {
    this.summaryError = false;
    try {
      this.summary = await this.inventory.summary();
    } catch (error) {
      console.error('Could not load stock counts.', error);
      this.summaryError = true;
    }
  }

  private async loadLocations(): Promise<void> {
    try {
      this.locations = await this.inventory.listLocations();
      this.locationOptions = [{ id: ALL_LOCATIONS, name: 'All locations' }, ...this.locations];
    } catch (error) {
      console.error('Could not load locations.', error);
    }
  }

  private applyFilters(): void {
    clearTimeout(this.searchTimer);
    this.offset = 0;
    void this.load();
  }
}
