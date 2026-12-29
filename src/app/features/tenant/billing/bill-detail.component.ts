import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { formatShortDate } from '../../../core/format/display-format';
import { BillDetail, BillsService, PaymentMode, billErrorMessage } from './bills.service';
import { PrintPreviewComponent } from './print-preview/print-preview.component';
import { BillFormat, ResolvedFormats, formatById, resolveFormats } from './bill-formats';
import { BillFormatsService } from './bill-formats.service';
import { formatMoney, formatQty, formatStamp } from './money';
import { printFormat } from './print-sheet';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const MODE_LABEL: Record<PaymentMode, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };
/** The format a person picked last at a location is offered first the next time, on this device. */
const CHOICE_KEY = 'hd.billFormat.';

/**
 * One bill: read it, print it, or void it. The bill is shown in one of the formats its location offers (Settings > Bill formats),
 * and Print uses the same format, so what is on screen is what comes out of the printer.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-bill-detail',
  templateUrl: './bill-detail.component.html',
  styleUrls: ['./bill-detail.component.scss'],
  imports: [PrintPreviewComponent, EmptyStateComponent, SkeletonComponent, FormsModule, RouterLink, DialogModule, ...UI]
})
export class BillDetailComponent implements OnInit {
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly bills = inject(BillsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly formats = inject(BillFormatsService);
  private readonly notifier = inject(Notifier);
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  /** The formats this bill's location offers. Until they are read, only the A4 invoice. */
  offered: ResolvedFormats = resolveFormats([], null);
  selected: BillFormat = this.offered.defaultFormat;
  readonly stamp = formatStamp;
  readonly money = formatMoney;
  readonly qty = formatQty;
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
  get place(): string {
    const location = this.bill?.location;
    return location ? [location.name, location.address, location.city].filter(Boolean).join(', ') : '';
  }
  get partyAddress(): string {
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
      this.breadcrumbs.setDetail(bill?.number ?? null);
      this.notFound = bill === null;
      if (bill) {
        await this.loadFormats(bill.location.id);
      }
    } catch (error) {
      console.error('Could not load the bill.', error);
      this.loadError = 'The bill could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  /** Reads which formats the bill's location offers. If that fails the A4 invoice still shows and prints. */
  private async loadFormats(locationId: string): Promise<void> {
    try {
      this.offered = await this.formats.forLocation(locationId);
    } catch (error) {
      console.error('Could not load the bill formats.', error);
      this.offered = resolveFormats([], null);
    }
    const remembered = formatById(this.remembered(locationId));
    this.selected = remembered && this.offered.formats.includes(remembered) ? remembered : this.offered.defaultFormat;
  }
  /** Shows the bill in another of the offered formats and remembers the choice for next time. */
  choose(id: string): void {
    const format = this.offered.formats.find(candidate => candidate.id === id);
    if (!format) {
      return;
    }
    this.selected = format;
    const locationId = this.bill?.location.id;
    if (locationId) {
      try {
        localStorage.setItem(CHOICE_KEY + locationId, format.id);
      } catch {
        // A browser that refuses storage just forgets the choice.
      }
    }
  }
  private remembered(locationId: string): string | null {
    try {
      return localStorage.getItem(CHOICE_KEY + locationId);
    } catch {
      return null;
    }
  }
  /** Prints the bill sheet only, on the paper of the chosen format. */
  print(): void {
    printFormat(this.selected);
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
