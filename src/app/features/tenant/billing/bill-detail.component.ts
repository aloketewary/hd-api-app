import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { documentText, letterhead } from '../../../core/tenant/tenant-display';
import { UI } from '../../../core/ui';
import { BillDetail, BillsService, PaymentMode, billErrorMessage } from './bills.service';
import { formatShortDate } from '../../../core/format/display-format';
import { formatMoney, formatQty, formatStamp } from './money';
import { printSheet } from './print-sheet';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const MODE_LABEL: Record<PaymentMode, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };

/** One bill: read it, print it (A4 or an 80 mm receipt), or void it. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-bill-detail',
  templateUrl: './bill-detail.component.html',
  styleUrls: ['./bill-detail.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FormsModule, RouterLink, DialogModule, ...UI]
})
export class BillDetailComponent implements OnInit {
  private readonly bills = inject(BillsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  /** What the business prints under its name, from the Business tab of Settings. */
  get letterhead(): { address: string; contact: string } {
    return letterhead(this.tenants.current()?.preferences);
  }
  /** The footer line and the terms from the Documents tab of Settings. */
  get text(): { footer: string; terms: string } {
    return documentText(this.tenants.current()?.preferences);
  }
  readonly money = formatMoney;
  readonly qty = formatQty;
  readonly stamp = formatStamp;
  bill: BillDetail | null = null;
  loading = true;
  loadError: string | null = null;
  notFound = false;
  voidOpen = false;
  voidReason = '';
  voiding = false;
  voidError: string | null = null;

  get canVoid(): boolean {
    return this.auth.can('bills.void') && this.bill?.status === 'final' && !this.hasCollections && !this.hasReturns;
  }
  /** Items were taken back from this bill, so it can no longer be voided. */
  get hasReturns(): boolean {
    return (this.bill?.returns.length ?? 0) > 0;
  }
  /** People who may void bills may take items back, while the bill is final and has something left to return. */
  get canReturn(): boolean {
    const bill = this.bill;
    return this.auth.can('bills.void') && bill?.status === 'final' && bill.items.some(item => item.returnedQuantity < item.quantity);
  }
  openReturn(): void {
    if (this.bill) {
      void this.router.navigateByUrl(this.tenants.link(`/home/bills/${this.bill.id}/return`));
    }
  }

  /** Money was collected against this bill after it was made, so it cannot be voided until those payments are. */
  get hasCollections(): boolean {
    return (this.bill?.collections.length ?? 0) > 0;
  }

  shortDate(iso: string): string {
    return formatShortDate(iso);
  }

  modeLabel(mode: PaymentMode): string {
    return MODE_LABEL[mode] ?? mode;
  }

  place(): string {
    const location = this.bill?.location;
    return location ? [location.name, location.address, location.city].filter(Boolean).join(', ') : '';
  }

  partyAddress(): string {
    const party = this.bill?.party;
    return party ? [party.address, party.city].filter(text => text !== '').join(', ') : '';
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    this.notFound = false;
    try {
      const bill = await this.bills.get(this.route.snapshot.paramMap.get('id') ?? '');
      this.bill = bill;
      this.notFound = bill === null;
    } catch (error) {
      console.error('Could not load the bill.', error);
      this.loadError = 'The bill could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  /** Prints the bill sheet only, on A4 or as an 80 mm receipt. */
  print(kind: 'a4' | 'receipt'): void {
    printSheet(kind);
  }

  openVoid(): void {
    this.voidReason = '';
    this.voidError = null;
    this.voidOpen = true;
  }

  async confirmVoid(): Promise<void> {
    if (this.voiding || !this.bill) {
      return;
    }
    const reason = this.voidReason.trim();
    if (reason === '') {
      this.voidError = 'Give a reason.';
      return;
    }
    this.voiding = true;
    this.voidError = null;
    try {
      await this.bills.void(this.bill.id, reason);
      this.notifier.info(`${this.bill.number} was voided and its stock returned.`);
      this.voidOpen = false;
      await this.load();
    } catch (error) {
      console.error('Voiding the bill failed.', error);
      this.voidError = billErrorMessage(error, 'The bill could not be voided. Try again.');
    } finally {
      this.voiding = false;
    }
  }
}
