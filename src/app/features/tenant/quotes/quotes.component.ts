import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { formatMoney, formatStamp } from '../billing/money';
import { QUOTE_STATUS_LABEL, QuoteFilter, QuoteStatus, QuoteSummary, QuotesService } from './quotes.service';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const PAGE_SIZE = 25;

/** Quotations, newest first. A status can be chosen from the link on the dashboard (?status=pending). */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-quotes',
  templateUrl: './quotes.component.html',
  styleUrls: ['./quotes.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FabActionsComponent, PlatformPageHeaderComponent, FormsModule, RouterLink, ...UI]
})
export class QuotesComponent implements OnInit, OnDestroy {
  private readonly quotes = inject(QuotesService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  private readonly router = inject(Router);
  readonly money = formatMoney;
  readonly stamp = formatStamp;
  readonly statusLabel = (status: QuoteStatus): string => QUOTE_STATUS_LABEL[status];
  readonly statuses: { label: string; value: 'all' | QuoteStatus }[] = [
    { label: 'All quotations', value: 'all' },
    { label: QUOTE_STATUS_LABEL.pending, value: 'pending' },
    { label: QUOTE_STATUS_LABEL.approved, value: 'approved' },
    { label: QUOTE_STATUS_LABEL.billed, value: 'billed' },
    { label: QUOTE_STATUS_LABEL.expired, value: 'expired' },
    { label: QUOTE_STATUS_LABEL.rejected, value: 'rejected' },
    { label: QUOTE_STATUS_LABEL.cancelled, value: 'cancelled' }
  ];
  rows: QuoteSummary[] = [];
  total = 0;
  offset = 0;
  search = '';
  status: 'all' | QuoteStatus = 'all';
  from = '';
  to = '';
  loading = true;
  loadError: string | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private loadToken = 0;

  get canCreate(): boolean {
    return this.auth.can('quotes.create');
  }

  newQuote(): void {
    void this.router.navigateByUrl(this.tenants.link('/home/new-quote'));
  }

  setStatus(value: 'all' | QuoteStatus): void {
    this.status = value;
    this.applyFilters();
  }

  /** Chip tone for a status: green once approved or billed, amber while it waits, red when rejected. */
  tone(status: QuoteStatus): string {
    return status === 'approved' || status === 'billed' ? 'is-good' : status === 'pending' ? 'is-warn' : status === 'rejected' ? 'is-bad' : '';
  }

  get from1(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }

  get to1(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }

  get filtered(): boolean {
    return this.search.trim() !== '' || this.status !== 'all' || this.from !== '' || this.to !== '';
  }

  ngOnInit(): void {
    const requested = this.route?.snapshot.queryParamMap?.get('status');
    if (requested && this.statuses.some(option => option.value === requested)) {
      this.status = requested as QuoteStatus;
    }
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

  applyFilters(): void {
    clearTimeout(this.searchTimer);
    this.offset = 0;
    void this.load();
  }

  clearFilters(): void {
    this.search = '';
    this.status = 'all';
    this.from = '';
    this.to = '';
    this.applyFilters();
  }

  page(direction: -1 | 1): void {
    this.offset = Math.max(0, this.offset + direction * PAGE_SIZE);
    void this.load();
  }

  async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading = true;
    this.loadError = null;
    const filter: QuoteFilter = {
      search: this.search.trim(),
      status: this.status,
      from: this.from || null,
      to: this.to || null,
      limit: PAGE_SIZE,
      offset: this.offset
    };
    try {
      const page = await this.quotes.list(filter);
      if (token === this.loadToken) {
        this.rows = page.rows;
        this.total = page.total;
      }
    } catch (error) {
      if (token === this.loadToken) {
        console.error('Could not load quotations.', error);
        this.loadError = 'Quotations could not be loaded. Try again.';
      }
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
      }
    }
  }
}
