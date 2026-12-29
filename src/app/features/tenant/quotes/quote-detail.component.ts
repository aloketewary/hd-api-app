import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { documentText, letterhead } from '../../../core/tenant/tenant-display';
import { UI } from '../../../core/ui';
import { PaymentInput, PaymentMode, billErrorMessage } from '../billing/bills.service';
import { formatMoney, formatQty, formatStamp, round2 } from '../billing/money';
import { printSheet } from '../billing/print-sheet';
import { QuoteReferralComponent } from './quote-referral.component';
import { QUOTE_STATUS_LABEL, QuoteDetail, QuotesService } from './quotes.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

interface PaymentRow {
  mode: PaymentMode;
  amount: number | null;
  reference: string;
}

type Closing = 'reject' | 'cancel';

/** One quotation: read it, print it, approve or reject it, cancel it, or turn it into a bill. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-quote-detail',
  templateUrl: './quote-detail.component.html',
  styleUrls: ['./quote-detail.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FormsModule, RouterLink, DialogModule, QuoteReferralComponent, ...UI]
})
export class QuoteDetailComponent implements OnInit {
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly quotes = inject(QuotesService);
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
  readonly label = QUOTE_STATUS_LABEL;
  readonly modes: { value: PaymentMode; label: string }[] = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    { value: 'bank', label: 'Bank transfer' }
  ];
  quote: QuoteDetail | null = null;
  loading = true;
  loadError: string | null = null;
  notFound = false;
  working = false;
  actionError: string | null = null;
  closing: Closing | null = null;
  closingReason = '';
  billOpen = false;
  payments: PaymentRow[] = [];
  billError: string | null = null;
  private billRequestId = '';
  private billSignature = '';

  get canApprove(): boolean {
    return this.auth.can('quotes.approve') && this.quote?.status === 'pending';
  }

  get canCancel(): boolean {
    const quote = this.quote;
    if (!quote || (quote.status !== 'pending' && quote.status !== 'approved')) {
      return false;
    }
    return (quote.madeByYou && this.auth.can('quotes.create')) || this.auth.can('quotes.approve');
  }

  /** The referral fee can be set until the quotation is approved. */
  get canSetReferral(): boolean {
    return this.auth.can('referrals.manage') && this.quote?.status === 'pending';
  }
  get canBill(): boolean {
    return this.auth.can('bills.create') && this.quote?.status === 'approved';
  }

  get paid(): number {
    return round2(this.payments.reduce((sum, payment) => sum + (payment.amount ?? 0), 0));
  }

  /** What is left after the payments. It goes on credit against this customer. */
  get due(): number {
    return round2((this.quote?.grandTotal ?? 0) - this.paid);
  }

  get billProblems(): string[] {
    const problems: string[] = [];
    if (this.payments.some(payment => !payment.amount || payment.amount <= 0)) {
      problems.push('Enter an amount for every payment, or remove it.');
    }
    if (this.due < 0) {
      problems.push('The payments are more than the bill total.');
    }
    return problems;
  }

  place(): string {
    const location = this.quote?.location;
    return location ? [location.name, location.address, location.city].filter(Boolean).join(', ') : '';
  }

  partyAddress(): string {
    const party = this.quote?.party;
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
      const quote = await this.quotes.get(this.route.snapshot.paramMap.get('id') ?? '');
      this.quote = quote;
      this.breadcrumbs.setDetail(quote?.number ?? null);
      this.notFound = quote === null;
    } catch (error) {
      console.error('Could not load the quotation.', error);
      this.loadError = 'The quotation could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  print(): void {
    printSheet('a4');
  }

  async approve(): Promise<void> {
    if (this.working || !this.quote) {
      return;
    }
    this.working = true;
    this.actionError = null;
    try {
      await this.quotes.approve(this.quote.id);
      this.notifier.info(`${this.quote.number} was approved.`);
      await this.load();
    } catch (error) {
      console.error('Approving failed.', error);
      this.actionError = billErrorMessage(error, 'The quotation could not be approved. Try again.');
    } finally {
      this.working = false;
    }
  }

  openClosing(kind: Closing): void {
    this.closing = kind;
    this.closingReason = '';
    this.actionError = null;
  }

  async confirmClosing(): Promise<void> {
    if (this.working || !this.quote || !this.closing) {
      return;
    }
    const reason = this.closingReason.trim();
    if (reason === '') {
      this.actionError = 'Give a reason.';
      return;
    }
    this.working = true;
    this.actionError = null;
    const kind = this.closing;
    try {
      if (kind === 'reject') {
        await this.quotes.reject(this.quote.id, reason);
      } else {
        await this.quotes.cancel(this.quote.id, reason);
      }
      this.notifier.info(`${this.quote.number} was ${kind === 'reject' ? 'rejected' : 'cancelled'}.`);
      this.closing = null;
      await this.load();
    } catch (error) {
      console.error('Closing the quotation failed.', error);
      this.actionError = billErrorMessage(error, 'The quotation could not be changed. Try again.');
    } finally {
      this.working = false;
    }
  }

  openBill(): void {
    this.payments = [];
    this.billError = null;
    this.billOpen = true;
  }

  addPayment(mode: PaymentMode = 'cash', amount: number | null = null): void {
    this.payments = [...this.payments, { mode, amount, reference: '' }];
  }

  removePayment(payment: PaymentRow): void {
    this.payments = this.payments.filter(item => item !== payment);
  }

  setPaymentAmount(payment: PaymentRow, raw: string): void {
    payment.amount = raw.trim() === '' ? null : Number(raw);
  }

  payRest(): void {
    if (this.due > 0) {
      this.addPayment('cash', this.due);
    }
  }

  async confirmBill(): Promise<void> {
    if (this.working || !this.quote || this.billProblems.length > 0) {
      return;
    }
    const payments: PaymentInput[] = this.payments.map(payment => ({
      mode: payment.mode,
      amount: round2(payment.amount ?? 0),
      reference: payment.reference.trim()
    }));
    // The same request id is reused only while the payments are exactly the same.
    const signature = JSON.stringify({ quote: this.quote.id, payments });
    if (signature !== this.billSignature || !this.billRequestId) {
      this.billSignature = signature;
      this.billRequestId = crypto.randomUUID();
    }
    this.working = true;
    this.billError = null;
    try {
      const billId = await this.quotes.billFromQuote(this.billRequestId, this.quote.id, payments);
      this.billRequestId = '';
      this.billSignature = '';
      this.billOpen = false;
      this.notifier.info('The bill was saved.');
      await this.router.navigateByUrl(this.tenants.link(`/home/bills/${billId}`));
    } catch (error) {
      console.error('Billing the quotation failed.', error);
      this.billError = billErrorMessage(error, 'The bill could not be saved. Try again.');
    } finally {
      this.working = false;
    }
  }
}
