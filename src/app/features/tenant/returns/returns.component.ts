import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { formatMoney, formatStamp } from '../billing/money';
import { CreditNoteFilter, CreditNoteSummary, ReturnsService } from './returns.service';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
const PAGE_SIZE = 25;
/** Credit notes, newest first, with what they came to and what was paid back. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-returns',
  templateUrl: './returns.component.html',
  styleUrls: ['./returns.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, PlatformPageHeaderComponent, FormsModule, RouterLink, ...UI]
})
export class ReturnsComponent implements OnInit, OnDestroy {
  private readonly returns = inject(ReturnsService);
  readonly tenants = inject(TenantService);
  private readonly router = inject(Router);
  readonly money = formatMoney;
  readonly stamp = formatStamp;
  rows: CreditNoteSummary[] = [];
  total = 0;
  rangeTotal = 0;
  rangeRefund = 0;
  offset = 0;
  search = '';
  from = '';
  to = '';
  loading = true;
  loadError: string | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private loadToken = 0;

  findBill(): void {
    void this.router.navigateByUrl(this.tenants.link('/home/bills'));
  }

  get from1(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }

  get to1(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }

  get filtered(): boolean {
    return this.search.trim() !== '' || this.from !== '' || this.to !== '';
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
    const filter: CreditNoteFilter = { search: this.search.trim(), from: this.from || null, to: this.to || null, limit: PAGE_SIZE, offset: this.offset };
    try {
      const page = await this.returns.list(filter);
      if (token === this.loadToken) {
        this.rows = page.rows;
        this.total = page.total;
        this.rangeTotal = page.rangeTotal;
        this.rangeRefund = page.rangeRefund;
      }
    } catch (error) {
      if (token === this.loadToken) {
        console.error('Could not load returns.', error);
        this.loadError = 'Returns could not be loaded. Try again.';
      }
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
      }
    }
  }
}
