import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule, ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import {
  InventoryService,
  LocationRow,
  ReceiptRow,
  StockRow,
  StockSummary,
  formatQuantity,
  inventoryErrorMessage
} from '../inventory/inventory.service';
import { formatMoney, formatStamp } from '../billing/money';
import {
  CostBasis,
  STOCK_FILTERS,
  StockFilterStatus,
  averageCost,
  countError,
  levelError,
  receiveCostError,
  receiveQuantityError,
  statusFromParam,
  statusReason,
  statusText,
  quantityLimit,
  unitCostFrom
} from './stock-view';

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
  imports: [EmptyStateComponent, FormsModule, ReactiveFormsModule, DialogModule, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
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
  readonly money = formatMoney;
  readonly stamp = formatStamp;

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

  receiveRow: StockRow | null = null;
  receiveOpen = false;
  receiveSaving = false;
  receiveSubmitted = false;
  receiveFailure: string | null = null;
  /** Whether the cost typed is for the whole batch (what the supplier billed) or for one unit. */
  receiveBasis: CostBasis = 'total';
  /** Stock on hand across all locations and the buy price before this batch. The price is null without cost access. */
  receiveBefore: { onHand: number; buyPrice: number | null } | null = null;
  receipts: ReceiptRow[] = [];
  readonly receiveForm: UntypedFormGroup = this.fb.group({
    quantity: [null],
    cost: [null],
    sellingPrice: [null],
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

  get canSeeCost(): boolean {
    return this.auth.can('products.cost.view');
  }
  get canSetPrice(): boolean {
    return this.auth.can('products.manage');
  }
  /** The price of one unit for this batch, worked out from what was typed. Null until there is enough to work it out. */
  get receiveUnitCost(): number | null {
    const value = this.receiveForm.getRawValue();
    return unitCostFrom(this.receiveBasis, value.cost, value.quantity);
  }
  /** The buy price once this batch is averaged in, or null while it cannot be worked out. */
  get receiveAverage(): number | null {
    const unitCost = this.receiveUnitCost;
    const quantity = Number(this.receiveForm.getRawValue().quantity);
    const before = this.receiveBefore;
    if (unitCost === null || !before || before.buyPrice === null || !(quantity > 0)) {
      return null;
    }
    return averageCost(before.onHand, before.buyPrice, quantity, unitCost);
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

  async openReceive(row: StockRow): Promise<void> {
    this.receiveRow = row;
    this.receiveSubmitted = false;
    this.receiveFailure = null;
    this.receiveBasis = 'total';
    this.receiveBefore = null;
    this.receipts = [];
    this.receiveForm.reset({ quantity: null, cost: null, sellingPrice: null, note: '' });
    this.receiveOpen = true;
    // The dialog is usable at once. The history and the current price fill in when they arrive, and may fail on their own.
    const [context, history] = await Promise.allSettled([
      this.inventory.costContext(row.variantId, this.canSeeCost),
      this.inventory.recentReceipts(row.variantId)
    ]);
    if (this.receiveRow !== row) {
      return;
    }
    this.receiveBefore = context.status === 'fulfilled' ? context.value : null;
    this.receipts = history.status === 'fulfilled' ? history.value : [];
  }
  setReceiveBasis(basis: CostBasis): void {
    this.receiveBasis = basis;
  }
  receiveQuantityMessage(): string | null {
    return receiveQuantityError(this.receiveForm.controls['quantity'].value);
  }
  receiveCostMessage(): string | null {
    return receiveCostError(this.receiveForm.controls['cost'].value);
  }
  receivePriceMessage(): string | null {
    return receiveCostError(this.receiveForm.controls['sellingPrice'].value);
  }
  async saveReceive(): Promise<void> {
    if (this.receiveSaving || !this.receiveRow) {
      return;
    }
    this.receiveSubmitted = true;
    this.receiveFailure = null;
    if (this.receiveQuantityMessage() || this.receiveCostMessage() || this.receivePriceMessage()) {
      return;
    }
    const row = this.receiveRow;
    const value = this.receiveForm.getRawValue();
    const blank = (input: unknown) => input === null || input === undefined || String(input).trim() === '';
    this.receiveSaving = true;
    try {
      const result = await this.inventory.receiveStock({
        variantId: row.variantId,
        locationId: row.locationId,
        quantity: Number(value.quantity),
        unitCost: this.canSeeCost ? this.receiveUnitCost : null,
        sellingPrice: this.canSetPrice && !blank(value.sellingPrice) ? Number(value.sellingPrice) : null,
        note: String(value.note ?? '').trim()
      });
      const price = result.buyPrice === null ? '' : ` Buy price is now ${formatMoney(result.buyPrice)} per ${row.unitSymbol}.`;
      this.notifier.info(`${formatQuantity(Number(value.quantity))} ${row.unitSymbol} of ${this.itemName(row)} received at ${row.locationName}.${price}`);
      this.receiveOpen = false;
      await Promise.all([this.load(), this.loadSummary()]);
    } catch (error) {
      console.error('Receiving stock failed.', error);
      this.receiveFailure = inventoryErrorMessage(error, 'The stock could not be received. Try again.');
    } finally {
      this.receiveSaving = false;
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
    return quantityLimit(number);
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
