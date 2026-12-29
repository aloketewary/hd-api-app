import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { formatMoney } from '../billing/money';
import { CreditParty, KhataService, ageInDays } from './khata.service';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const PAGE_SIZE = 25;

/** Customers who owe money, the biggest first, with how long the oldest credit has been waiting. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-credit',
  templateUrl: './credit.component.html',
  styleUrls: ['./credit.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, PlatformPageHeaderComponent, RouterLink, ...UI]
})
export class CreditComponent implements OnInit, OnDestroy {
  private readonly khata = inject(KhataService);
  readonly tenants = inject(TenantService);
  readonly money = formatMoney;
  rows: CreditParty[] = [];
  total = 0;
  totalOwed = 0;
  offset = 0;
  search = '';
  loading = true;
  loadError: string | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private loadToken = 0;

  get from(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }

  get to(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }

  ngOnInit(): void {
    void this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  /** "12 days", "today", or "-" when there is no date. */
  age(row: CreditParty): string {
    const days = ageInDays(row.oldestAt);
    if (days === null) {
      return '-';
    }
    return days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`;
  }

  /** Credit that has waited a month or more. */
  isOld(row: CreditParty): boolean {
    return (ageInDays(row.oldestAt) ?? 0) >= 30;
  }

  onSearch(value: string): void {
    this.search = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.offset = 0;
      void this.load();
    }, 300);
  }

  page(direction: -1 | 1): void {
    this.offset = Math.max(0, this.offset + direction * PAGE_SIZE);
    void this.load();
  }

  async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading = true;
    this.loadError = null;
    try {
      const page = await this.khata.listCreditParties(this.search.trim(), PAGE_SIZE, this.offset);
      if (token === this.loadToken) {
        this.rows = page.rows;
        this.total = page.total;
        this.totalOwed = page.totalOwed;
      }
    } catch (error) {
      if (token === this.loadToken) {
        console.error('Could not load credit.', error);
        this.loadError = 'Credit could not be loaded. Try again.';
      }
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
      }
    }
  }
}
