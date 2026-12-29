import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { InventoryService } from '../inventory/inventory.service';
import { AttentionService } from '../shell/attention.service';
import { Notice, toNotices } from '../shell/notification-view';
const PAGE_SIZE = 25;
export type NotificationFilter = 'attention' | 'out' | 'low';
/**
 * Everything that needs attention, in pages. Today that is stock that is out or running low in the locations the person
 * may use. The bell menu in the header shows the first three and links here.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-notifications',
  templateUrl: './notifications.component.html',
  styleUrls: ['./notifications.component.scss'],
  imports: [RouterLink, EmptyStateComponent, SkeletonComponent, PlatformPageHeaderComponent, ...UI]
})
export class NotificationsComponent implements OnInit {
  private readonly inventory = inject(InventoryService);
  readonly attention = inject(AttentionService);
  readonly tenants = inject(TenantService);
  readonly filters: readonly { value: NotificationFilter; label: string }[] = [
    { value: 'attention', label: 'All' },
    { value: 'out', label: 'Out of stock' },
    { value: 'low', label: 'Low stock' }
  ];
  filter: NotificationFilter = 'attention';
  notices: Notice[] = [];
  total = 0;
  offset = 0;
  loading = true;
  loadError: string | null = null;
  get from(): number {
    return this.total === 0 ? 0 : this.offset + 1;
  }
  get to(): number {
    return Math.min(this.offset + PAGE_SIZE, this.total);
  }
  /** The number on a filter chip, from the counts of variants that the bell uses. */
  countFor(filter: NotificationFilter): number | null {
    const counts = this.attention.counts();
    if (!counts) {
      return null;
    }
    return filter === 'out' ? counts.out : filter === 'low' ? counts.low : counts.out + counts.low;
  }
  ngOnInit(): void {
    void this.attention.refresh();
    void this.load();
  }
  setFilter(filter: NotificationFilter): void {
    if (this.filter === filter) {
      return;
    }
    this.filter = filter;
    this.offset = 0;
    void this.load();
  }
  async page(direction: 1 | -1): Promise<void> {
    const next = this.offset + direction * PAGE_SIZE;
    if (next < 0 || next >= this.total) {
      return;
    }
    this.offset = next;
    await this.load();
  }
  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      const page = await this.inventory.listStock({ search: '', locationId: null, status: this.filter, limit: PAGE_SIZE, offset: this.offset });
      this.notices = toNotices(page.rows);
      this.total = page.total;
    } catch (error) {
      console.error('Could not load notifications.', error);
      this.loadError = 'Notifications could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }
}
