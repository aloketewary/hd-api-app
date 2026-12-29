import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { BillFilter, BillPage, BillStatus, BillSummary, BillsService } from './bills.service';
import { formatMoney, formatStamp } from './money';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

const PAGE_SIZE = 25;

/** Past bills, newest first, with the totals of whatever the filters match. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-bills',
  templateUrl: './bills.component.html',
  styleUrls: ['./bills.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FabActionsComponent, PlatformPageHeaderComponent, FormsModule, RouterLink, ...UI]
})
export class BillsComponent implements OnInit, OnDestroy {
  private readonly bills = inject(BillsService);
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  private readonly router = inject(Router);
  readonly money = formatMoney;
  readonly stamp = formatStamp;
  readonly statuses: { label: string; value: 'all' | BillStatus }[] = [
    { label: 'All', value: 'all' },
    { label: 'Final', value: 'final' },
    { label: 'Void', value: 'voided' }
  ];
  rows: BillSummary[] = [];
  total = 0;
  rangeTotal = 0;
  rangeBalance = 0;
  offset = 0;
  search = '';
  status: 'all' | BillStatus = 'all';
  from = '';
  to = '';
  loading = true;
  loadError: string | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private loadToken = 0;

  newBill(): void {
    void this.router.navigateByUrl(this.tenants.link('/home/new-bill'));
  }

  get canCreate(): boolean {
    return this.auth.can('bills.create');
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

  setStatus(status: 'all' | BillStatus): void {
    this.status = status;
    this.applyFilters();
  }

  today(): void {
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    this.from = day;
    this.to = day;
    this.applyFilters();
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
    const filter: BillFilter = {
      search: this.search.trim(),
      status: this.status,
      from: this.from || null,
      to: this.to || null,
      limit: PAGE_SIZE,
      offset: this.offset
    };
    try {
      const page: BillPage = await this.bills.list(filter);
      if (token === this.loadToken) {
        this.rows = page.rows;
        this.total = page.total;
        this.rangeTotal = page.rangeTotal;
        this.rangeBalance = page.rangeBalance;
      }
    } catch (error) {
      if (token === this.loadToken) {
        console.error('Could not load bills.', error);
        this.loadError = 'Bills could not be loaded. Try again.';
      }
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
      }
    }
  }
}
