import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UI } from '../../../core/ui';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { DonutComponent } from '../charts/donut.component';
import { SparklineComponent } from '../charts/sparkline.component';
import { CreateWorkspaceDialogComponent } from '../create-workspace-dialog/create-workspace-dialog.component';
import { PlatformPageHeaderComponent } from '../platform-page-header/platform-page-header.component';
import {
  attentionItems,
  groupAttention,
  firstName,
  greeting,
  monthlyCreated,
  peopleByPlan,
  subscriptionSegments
} from '../platform-insights';
import { newestFirst, summarizeTenants } from '../platform-stats';
import { subscriptionUsage, summarizeSubscriptions } from '../platform-subscription';
import { PlatformAdmin, PlatformService, PlatformSubscription, PlatformTenant } from '../platform.service';

/** Landing page of the platform: what is running, what needs attention, and how the platform is growing. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-dashboard',
  templateUrl: './platform-dashboard.component.html',
  styleUrls: ['./platform-dashboard.component.scss'],
  imports: [SkeletonComponent, EmptyStateComponent, RouterLink, DatePipe, PlatformPageHeaderComponent, CreateWorkspaceDialogComponent, DonutComponent, SparklineComponent, ...UI]
})
export class PlatformDashboardComponent implements OnInit {
  private readonly platform = inject(PlatformService);

  readonly tenants = signal<PlatformTenant[]>([]);
  readonly subscriptions = signal<PlatformSubscription[]>([]);
  readonly admins = signal<PlatformAdmin[]>([]);
  readonly now = signal(new Date());
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  /** Set when the workspace list loaded but subscriptions or admins did not. */
  readonly partial = signal(false);
  createOpen = false;

  readonly summary = computed(() => summarizeTenants(this.tenants()));
  readonly subTotals = computed(() => summarizeSubscriptions(this.subscriptions()));
  readonly attention = computed(() => attentionItems(this.subscriptions(), this.admins(), this.now()));
  /** One entry per workspace or admin, so a workspace with three problems is one row, not three. */
  readonly groups = computed(() => groupAttention(this.attention()));
  readonly highCount = computed(() => this.groups().filter(group => group.severity === 'high').length);
  readonly segments = computed(() => subscriptionSegments(this.subscriptions()));
  readonly months = computed(() => monthlyCreated(this.tenants(), this.now()));
  readonly monthMax = computed(() => Math.max(1, ...this.months().map(month => month.count)));
  readonly anyCreated = computed(() => this.months().some(month => month.count > 0));
  readonly growth = computed(() => this.months().map(month => month.total));
  readonly plans = computed(() => peopleByPlan(this.subscriptions()));
  readonly planMax = computed(() => Math.max(1, ...this.plans().map(plan => plan.people)));
  readonly invited = computed(() => this.admins().filter(admin => !admin.lastSignInAt).length);
  readonly trialsEndingSoon = computed(() => this.attention().filter(item => item.id.startsWith('ending:')).length);
  readonly greetingText = computed(() => {
    const name = firstName(this.admins().find(admin => admin.isYou)?.email);
    return name ? `${greeting(this.now())}, ${name}` : greeting(this.now());
  });
  readonly monthsLabel = computed(() => 'Workspaces created per month: ' + this.months().map(m => `${m.label} ${m.count}`).join(', '));
  readonly rows = computed(() => {
    const bySlug = new Map(this.subscriptions().map(sub => [sub.slug, sub]));
    return newestFirst(this.tenants(), 6).map(tenant => {
      const sub = bySlug.get(tenant.slug);
      const usage = sub ? subscriptionUsage(sub) : null;
      const percent = sub && sub.maxUsers ? Math.min(100, Math.round((sub.userCount / sub.maxUsers) * 100)) : 0;
      return { tenant, planName: sub?.planName ?? null, usage, percent, hasLimit: !!sub?.maxUsers };
    });
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    this.partial.set(false);
    try {
      const [tenants, subs, admins] = await Promise.allSettled([
        this.platform.listTenants(),
        this.platform.listSubscriptions(),
        this.platform.listAdmins()
      ]);
      if (tenants.status === 'rejected') {
        throw tenants.reason;
      }
      this.tenants.set(tenants.value);
      this.subscriptions.set(subs.status === 'fulfilled' ? subs.value : []);
      this.admins.set(admins.status === 'fulfilled' ? admins.value : []);
      this.partial.set(subs.status === 'rejected' || admins.status === 'rejected');
      this.now.set(new Date());
    } catch (error) {
      console.error('Could not load workspaces.', error);
      this.loadError.set('Workspaces could not be loaded. Try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
