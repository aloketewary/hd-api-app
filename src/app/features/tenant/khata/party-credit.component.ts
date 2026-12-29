import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { LocationContext, LocationOption } from '../../../core/tenant/location-context.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { PaymentMode, billErrorMessage } from '../billing/bills.service';
import { formatMoney, formatStamp, round2 } from '../billing/money';
import { CollectionRow, KhataService, OpenBill, PartyCredit, StatementRow, withRunningBalance } from './khata.service';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const MODE_LABEL: Record<PaymentMode, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };

/** One customer's credit: what they owe, the bills behind it, a statement, and the payments received. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-party-credit',
  templateUrl: './party-credit.component.html',
  styleUrls: ['./party-credit.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, PlatformPageHeaderComponent, FormsModule, RouterLink, DialogModule, ...UI]
})
export class PartyCreditComponent implements OnInit {
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly khata = inject(KhataService);
  private readonly locationContext = inject(LocationContext);
  private readonly route = inject(ActivatedRoute);
  private readonly notifier = inject(Notifier);
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  /** The choices for what a payment is applied to. */
  get applyOptions(): { value: string; label: string }[] {
    return [
      { value: '', label: 'The oldest credit first' },
      ...(this.credit?.openBills ?? []).map(bill => ({ value: bill.id, label: `Only bill ${bill.number} (owes ${formatMoney(bill.balance)})` }))
    ];
  }
  readonly money = formatMoney;
  readonly stamp = formatStamp;
  readonly modes: { value: PaymentMode; label: string }[] = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    { value: 'bank', label: 'Bank transfer' }
  ];
  credit: PartyCredit | null = null;
  statement: StatementRow[] = [];
  loading = true;
  loadError: string | null = null;
  notFound = false;
  working = false;
  // Collecting.
  collectOpen = false;
  get locations(): LocationOption[] {
    return this.locationContext.locations();
  }
  locationId = '';
  mode: PaymentMode = 'cash';
  amount: number | null = null;
  reference = '';
  note = '';
  applyTo = '';
  collectError: string | null = null;
  private requestId = '';
  private requestSignature = '';
  // Voiding a collection.
  voiding: CollectionRow | null = null;
  voidReason = '';
  voidError: string | null = null;
  // Opening balance.
  openingOpen = false;
  openingAmount: number | null = null;
  openingDate = '';
  openingError: string | null = null;

  /** True for text that is not empty. */
  readonly has = (text: string): boolean => text !== '';

  get canCollect(): boolean {
    return this.auth.can('khata.collect');
  }

  modeLabel(mode: PaymentMode): string {
    return MODE_LABEL[mode] ?? mode;
  }

  /** The most this collection can take: everything owed, or the one bill chosen. */
  get limit(): number {
    if (!this.credit) {
      return 0;
    }
    const chosen = this.credit.openBills.find(bill => bill.id === this.applyTo);
    return chosen ? chosen.balance : this.credit.outstanding;
  }

  get collectProblems(): string[] {
    const problems: string[] = [];
    const value = this.amount ?? 0;
    if (value <= 0) {
      problems.push('Enter an amount above zero.');
    } else if (round2(value) > this.limit) {
      problems.push(`That is more than ${this.applyTo ? 'the bill still owes' : 'the customer owes'} (${formatMoney(this.limit)}).`);
    }
    if (!this.locationId) {
      problems.push('Choose where the money was received.');
    }
    return problems;
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    this.notFound = false;
    try {
      const credit = await this.khata.getPartyCredit(this.route.snapshot.paramMap.get('id') ?? '');
      this.credit = credit;
      this.breadcrumbs.setDetail(credit?.party.name ?? null);
      this.statement = credit ? withRunningBalance(credit.statement) : [];
      this.notFound = credit === null;
    } catch (error) {
      console.error('Could not load the customer credit.', error);
      this.loadError = 'The credit could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  async openCollect(bill: OpenBill | null = null): Promise<void> {
    if (!this.credit) {
      return;
    }
    this.collectError = null;
    this.applyTo = bill?.id ?? '';
    this.amount = bill ? bill.balance : this.credit.outstanding;
    this.mode = 'cash';
    this.reference = '';
    this.note = '';
    this.collectOpen = true;
    await this.locationContext.load();
    if (this.locationContext.failed()) {
      this.collectError = 'Your locations could not be loaded. Close this and try again.';
    }
    this.locationId = this.locationContext.selectedId();
  }
  /** Changing the bill chosen resets the amount to what that bill owes. */
  onApplyChange(): void {
    this.amount = this.limit;
  }

  setAmount(raw: string): void {
    this.amount = raw.trim() === '' ? null : Number(raw);
  }

  async confirmCollect(): Promise<void> {
    if (this.working || !this.credit || this.collectProblems.length > 0) {
      return;
    }
    const request = {
      requestId: '',
      partyId: this.credit.party.id,
      locationId: this.locationId,
      mode: this.mode,
      amount: round2(this.amount ?? 0),
      reference: this.reference.trim(),
      note: this.note.trim(),
      billId: this.applyTo || null
    };
    // The same request id is reused only while the collection is exactly the same, so a retry cannot record it twice and an
    // edited one never matches one already recorded.
    const signature = JSON.stringify({ ...request, requestId: '' });
    if (signature !== this.requestSignature || !this.requestId) {
      this.requestSignature = signature;
      this.requestId = crypto.randomUUID();
    }
    request.requestId = this.requestId;
    this.working = true;
    this.collectError = null;
    try {
      await this.khata.collect(request);
      this.requestId = '';
      this.requestSignature = '';
      this.collectOpen = false;
      this.notifier.info(`${formatMoney(request.amount)} received from ${this.credit.party.name}.`);
      await this.load();
    } catch (error) {
      console.error('Recording the collection failed.', error);
      this.collectError = billErrorMessage(error, 'The payment could not be saved. Try again.');
    } finally {
      this.working = false;
    }
  }

  openVoid(row: CollectionRow): void {
    this.voiding = row;
    this.voidReason = '';
    this.voidError = null;
  }

  async confirmVoid(): Promise<void> {
    if (this.working || !this.voiding) {
      return;
    }
    const reason = this.voidReason.trim();
    if (reason === '') {
      this.voidError = 'Give a reason.';
      return;
    }
    this.working = true;
    this.voidError = null;
    try {
      await this.khata.voidCollection(this.voiding.id, reason);
      this.notifier.info('The payment was voided and the credit is back on the account.');
      this.voiding = null;
      await this.load();
    } catch (error) {
      console.error('Voiding the collection failed.', error);
      this.voidError = billErrorMessage(error, 'The payment could not be voided. Try again.');
    } finally {
      this.working = false;
    }
  }

  openOpening(): void {
    this.openingAmount = this.credit?.openingBalance ?? 0;
    this.openingDate = this.credit?.openingAsOf ?? '';
    this.openingError = null;
    this.openingOpen = true;
  }

  async confirmOpening(): Promise<void> {
    if (this.working || !this.credit) {
      return;
    }
    const value = this.openingAmount;
    if (value === null || value < 0) {
      this.openingError = 'Enter the amount, or 0 for none.';
      return;
    }
    this.working = true;
    this.openingError = null;
    try {
      await this.khata.setOpeningBalance(this.credit.party.id, round2(value), this.openingDate || null);
      this.openingOpen = false;
      this.notifier.info('The opening balance was saved.');
      await this.load();
    } catch (error) {
      console.error('Saving the opening balance failed.', error);
      this.openingError = billErrorMessage(error, 'The opening balance could not be saved. Try again.');
    } finally {
      this.working = false;
    }
  }
}
