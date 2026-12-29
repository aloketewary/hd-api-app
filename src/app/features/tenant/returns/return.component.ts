import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { BillDetail, BillItem, BillsService, PaymentMode, billErrorMessage } from '../billing/bills.service';
import { formatMoney, formatQty } from '../billing/money';
import { ReturnAmounts, returnAmounts, returnable, splitReturn } from './return-math';
import { ReturnsService } from './returns.service';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
export interface ReturnRow {
  item: BillItem;
  /** What can still be returned. */
  left: number;
  /** What the person typed. */
  qty: string;
  restock: boolean;
}
const MODES: { value: PaymentMode; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' }
];
/**
 * Take items back against one bill. The value of the items first cancels what the customer still owes on the bill, and
 * anything beyond that is paid back. The database works out the amounts again; the figures here are a preview.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-return',
  templateUrl: './return.component.html',
  styleUrls: ['./return.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, PlatformPageHeaderComponent, FormsModule, RouterLink, ...UI]
})
export class ReturnComponent implements OnInit {
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly bills = inject(BillsService);
  private readonly returns = inject(ReturnsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);
  readonly tenants = inject(TenantService);
  readonly money = formatMoney;
  readonly qtyText = formatQty;
  readonly modes = MODES;
  bill: BillDetail | null = null;
  rows: ReturnRow[] = [];
  loading = true;
  loadError: string | null = null;
  notFound = false;
  reason = '';
  refundMode: PaymentMode = 'cash';
  saving = false;
  submitted = false;
  saveError: string | null = null;
  private requestId = '';
  private requestSignature = '';

  ngOnInit(): void {
    void this.load();
  }

  /** The bill can take returns while it is final and has something left to return. */
  get open(): boolean {
    return !!this.bill && this.bill.status === 'final' && this.rows.some(row => row.left > 0);
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    this.notFound = false;
    try {
      const bill = await this.bills.get(this.route.snapshot.paramMap.get('id') ?? '');
      this.bill = bill;
      this.breadcrumbs.setDetail(bill?.number ?? null);
      this.notFound = bill === null;
      this.rows = (bill?.items ?? []).map(item => ({ item, left: returnable(item), qty: '', restock: true }));
    } catch (error) {
      console.error('Could not load the bill.', error);
      this.loadError = 'The bill could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  quantity(row: ReturnRow): number {
    const value = Number(row.qty.trim().replace(/,/g, ''));
    return row.qty.trim() === '' || !Number.isFinite(value) ? 0 : value;
  }

  rowError(row: ReturnRow): string | null {
    const value = this.quantity(row);
    if (row.qty.trim() === '') {
      return null;
    }
    if (!Number.isFinite(Number(row.qty.trim().replace(/,/g, ''))) || value < 0) {
      return 'Enter a number.';
    }
    if (Math.round(value * 1000) / 1000 !== value) {
      return 'Use up to 3 decimals.';
    }
    if (value > row.left) {
      return `Only ${formatQty(row.left)} ${row.item.unitSymbol} can be returned.`;
    }
    return null;
  }

  amounts(row: ReturnRow): ReturnAmounts {
    return this.rowError(row) ? { net: 0, tax: 0, total: 0 } : returnAmounts(row.item, this.quantity(row));
  }

  get chosen(): ReturnRow[] {
    return this.rows.filter(row => this.quantity(row) > 0 && !this.rowError(row));
  }

  get value(): number {
    return Math.round(this.chosen.reduce((sum, row) => sum + this.amounts(row).total, 0) * 100) / 100;
  }

  get split(): { applied: number; refund: number } {
    return splitReturn(this.value, this.bill?.balance ?? 0);
  }

  get hasRowError(): boolean {
    return this.rows.some(row => this.rowError(row) !== null);
  }

  get reasonError(): string | null {
    return this.submitted && this.reason.trim() === '' ? 'Give a reason.' : null;
  }

  fillAll(): void {
    for (const row of this.rows) {
      row.qty = row.left > 0 ? String(row.left) : '';
    }
  }

  clear(): void {
    for (const row of this.rows) {
      row.qty = '';
    }
  }

  async save(): Promise<void> {
    if (this.saving || !this.bill) {
      return;
    }
    this.submitted = true;
    this.saveError = null;
    if (this.chosen.length === 0 || this.hasRowError || this.reason.trim() === '') {
      if (this.chosen.length === 0) {
        this.saveError = 'Enter the quantity to return for at least one item.';
      }
      return;
    }
    const lines = this.chosen.map(row => ({ lineNo: row.item.lineNo, quantity: this.quantity(row), restock: row.restock }));
    const refundMode = this.split.refund > 0 ? this.refundMode : null;
    // The same request id is kept while nothing changes, so pressing the button again cannot make two returns.
    const signature = JSON.stringify([this.bill.id, lines, this.reason.trim(), refundMode]);
    if (signature !== this.requestSignature || !this.requestId) {
      this.requestSignature = signature;
      this.requestId = crypto.randomUUID();
    }
    this.saving = true;
    try {
      const id = await this.returns.create({ requestId: this.requestId, billId: this.bill.id, lines, reason: this.reason.trim(), refundMode });
      this.notifier.info('The return was recorded.');
      await this.router.navigateByUrl(this.tenants.link(`/home/returns/${id}`));
    } catch (error) {
      console.error('Saving the return failed.', error);
      this.saveError = billErrorMessage(error, 'The return could not be saved. Try again.');
    } finally {
      this.saving = false;
    }
  }
}
