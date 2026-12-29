import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { PaymentMode, billErrorMessage } from '../billing/bills.service';
import { formatMoney, formatStamp, round2 } from '../billing/money';
import { FeeStatus, PartyReferrals, ReferralsService } from './referrals.service';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
const MODE_LABEL: Record<PaymentMode, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };
const STATUS_LABEL: Record<FeeStatus, string> = { owed: 'Owed', 'part paid': 'Part paid', paid: 'Paid', cancelled: 'Cancelled' };
/** One contractor: what they are owed, the bills behind it and the payouts so far. Paying out needs referrals.manage. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-party-referrals',
  templateUrl: './party-referrals.component.html',
  styleUrls: ['./party-referrals.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, PlatformPageHeaderComponent, FormsModule, RouterLink, DialogModule, ...UI]
})
export class PartyReferralsComponent implements OnInit {
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly referrals = inject(ReferralsService);
  private readonly route = inject(ActivatedRoute);
  private readonly notifier = inject(Notifier);
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  readonly money = formatMoney;
  readonly stamp = formatStamp;
  readonly modes: { value: PaymentMode; label: string }[] = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    { value: 'bank', label: 'Bank transfer' }
  ];
  data: PartyReferrals | null = null;
  loading = true;
  loadError: string | null = null;
  notFound = false;
  working = false;
  payOpen = false;
  mode: PaymentMode = 'cash';
  amount: number | null = null;
  reference = '';
  note = '';
  payError: string | null = null;
  private requestId = '';
  private requestSignature = '';
  /** True for text that is not empty. */
  readonly has = (text: string): boolean => text !== '';

  get canPay(): boolean {
    return this.auth.can('referrals.manage');
  }

  modeLabel(mode: PaymentMode): string {
    return MODE_LABEL[mode] ?? mode;
  }

  statusLabel(status: FeeStatus): string {
    return STATUS_LABEL[status] ?? status;
  }

  get payProblems(): string[] {
    const problems: string[] = [];
    const value = this.amount ?? 0;
    if (value <= 0) {
      problems.push('Enter an amount above zero.');
    } else if (round2(value) > (this.data?.owed ?? 0)) {
      problems.push(`That is more than is owed (${formatMoney(this.data?.owed ?? 0)}).`);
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
      const data = await this.referrals.getParty(this.route.snapshot.paramMap.get('id') ?? '');
      this.data = data;
      this.breadcrumbs.setDetail(data?.party.name ?? null);
      this.notFound = data === null;
    } catch (error) {
      console.error('Could not load the referral fees.', error);
      this.loadError = 'The referral fees could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  openPay(): void {
    if (!this.data) {
      return;
    }
    this.payError = null;
    this.amount = this.data.owed;
    this.mode = 'cash';
    this.reference = '';
    this.note = '';
    this.payOpen = true;
  }

  setAmount(raw: string): void {
    this.amount = raw.trim() === '' ? null : Number(raw);
  }

  async confirmPay(): Promise<void> {
    if (this.working || !this.data || this.payProblems.length > 0) {
      return;
    }
    const request = {
      requestId: '',
      partyId: this.data.party.id,
      mode: this.mode,
      amount: round2(this.amount ?? 0),
      reference: this.reference.trim(),
      note: this.note.trim()
    };
    // The same request id is reused only while the payout is exactly the same, so a retry cannot pay twice.
    const signature = JSON.stringify({ ...request, requestId: '' });
    if (signature !== this.requestSignature || !this.requestId) {
      this.requestSignature = signature;
      this.requestId = crypto.randomUUID();
    }
    request.requestId = this.requestId;
    this.working = true;
    this.payError = null;
    try {
      await this.referrals.pay(request);
      this.requestId = '';
      this.requestSignature = '';
      this.payOpen = false;
      this.notifier.info(`${formatMoney(request.amount)} paid to ${this.data.party.name}.`);
      await this.load();
    } catch (error) {
      console.error('Recording the payout failed.', error);
      this.payError = billErrorMessage(error, 'The payout could not be saved. Try again.');
    } finally {
      this.working = false;
    }
  }
}
