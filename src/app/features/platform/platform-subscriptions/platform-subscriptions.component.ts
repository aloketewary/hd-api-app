import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UI } from '../../../core/ui';
import { avatarHue, initials } from '../platform-stats';
import { EditSubscriptionDialogComponent } from '../edit-subscription-dialog/edit-subscription-dialog.component';
import { PlatformPageHeaderComponent } from '../platform-page-header/platform-page-header.component';
import {
  STATUS_LABELS,
  SubscriptionFilter,
  filterSubscriptions,
  subscriptionBadge,
  subscriptionUsage,
  summarizeSubscriptions
} from '../platform-subscription';
import { PlatformPlan, PlatformService, PlatformSubscription, SUBSCRIPTION_STATUSES } from '../platform.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

/** Plans and the subscription of every workspace, with search, a status filter and an edit dialog. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-subscriptions',
  templateUrl: './platform-subscriptions.component.html',
  styleUrls: ['./platform-subscriptions.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FormsModule, DatePipe, PlatformPageHeaderComponent, EditSubscriptionDialogComponent, ...UI]
})
export class PlatformSubscriptionsComponent implements OnInit {
  private readonly platform = inject(PlatformService);
  private readonly route = inject(ActivatedRoute);

  readonly statusOptions: { label: string; value: SubscriptionFilter }[] = [
    { label: 'All statuses', value: 'all' },
    ...SUBSCRIPTION_STATUSES.map(value => ({ label: STATUS_LABELS[value], value }))
  ];

  readonly subscriptions = signal<PlatformSubscription[]>([]);
  readonly plans = signal<PlatformPlan[]>([]);
  readonly query = signal('');
  readonly status = signal<SubscriptionFilter>('all');
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly totals = computed(() => summarizeSubscriptions(this.subscriptions()));
  readonly rows = computed(() =>
    filterSubscriptions(this.subscriptions(), this.query(), this.status()).map(sub => ({
      sub,
      badge: subscriptionBadge(sub),
      usage: subscriptionUsage(sub)
    }))
  );
  readonly initials = initials;
  readonly hue = avatarHue;
  readonly editing = signal<PlatformSubscription | null>(null);
  editOpen = false;

  constructor() {
    // The search palette links here with ?q=<workspace address>.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const q = params.get('q');
      if (q !== null) {
        this.query.set(q);
      }
    });
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const [subscriptions, plans] = await Promise.all([this.platform.listSubscriptions(), this.platform.listPlans()]);
      this.subscriptions.set(subscriptions);
      this.plans.set(plans);
    } catch (error) {
      console.error('Could not load subscriptions.', error);
      this.loadError.set('Subscriptions could not be loaded. Try again.');
    } finally {
      this.loading.set(false);
    }
  }

  edit(sub: PlatformSubscription): void {
    this.editing.set(sub);
    this.editOpen = true;
  }

  clearFilters(): void {
    this.query.set('');
    this.status.set('all');
  }

  /** Share of all workspaces on a plan, 0 to 100, for the plan card's bar. */
  planShare(plan: PlatformPlan): number {
    const total = this.subscriptions().length;
    return total ? Math.round((plan.subscriberCount / total) * 100) : 0;
  }

  usagePercent(sub: PlatformSubscription): number {
    return sub.maxUsers ? Math.min(100, Math.round((sub.userCount / sub.maxUsers) * 100)) : 0;
  }

  planLimit(plan: PlatformPlan): string {
    return plan.maxUsers === null ? 'Unlimited users' : `Up to ${plan.maxUsers} users`;
  }
}
