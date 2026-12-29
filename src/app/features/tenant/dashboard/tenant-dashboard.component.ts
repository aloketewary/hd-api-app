import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { ActivityItem, DashboardKpis, DashboardService, MovementPoint, SalesPoint, SalesSummary, SalesTarget, TopProduct } from '../../../core/dashboard/dashboard.service';
import { DashboardSource, KpiMetric, WidgetDef, resolveDashboard, sourcesOf } from '../../../core/dashboard/dashboard-layout';
import { availableNav } from '../../../core/nav/tenant-nav';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { QuotesService, QuotesSummary } from '../quotes/quotes.service';
import { ReferralsService, ReferralsSummary } from '../referrals/referrals.service';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { ActivityListComponent } from './widgets/activity-list.component';
import { AttentionPanelComponent } from './widgets/attention-panel.component';
import { formatAmount, formatMoneyCompact } from './widgets/format';
import { KpiCard, KpiCardComponent } from './widgets/kpi-card.component';
import { QuotesPanelComponent } from './widgets/quotes-panel.component';
import { MovementChartComponent } from './widgets/movement-chart.component';
import { SalesChartComponent } from './widgets/sales-chart.component';
import { TargetGaugeComponent } from './widgets/target-gauge.component';
import { TopProductsComponent } from './widgets/top-products.component';

/** What one data source is doing. A failed source only affects the widgets that read it. */
interface Loadable<T> {
  status: 'loading' | 'ready' | 'error';
  data: T | null;
}
const loading = <T>(): Loadable<T> => ({ status: 'loading', data: null });

/**
 * First page after sign-in: a greeting, the widgets that fit the person's permissions (see dashboard-layout.ts) and a
 * shortcut to every page they may open.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tenant-dashboard',
  imports: [
    RouterLink, PlatformPageHeaderComponent, SkeletonComponent, KpiCardComponent, MovementChartComponent, ActivityListComponent,
    AttentionPanelComponent, SalesChartComponent, TopProductsComponent, QuotesPanelComponent, TargetGaugeComponent, ...UI
  ],
  template: `
    <div class="hero">
      <app-platform-page-header class="hero-head" [eyebrow]="workspace" [heading]="greeting()" [intro]="roleIntro()">
        <span class="today">{{ today }}</span>
        @if (auth.can('bills.create')) {
          <a class="new-bill" [routerLink]="tenants.link('/home/new-bill')">New bill</a>
        }
      </app-platform-page-header>
      @if (kpiWidgets().length > 0) {
        <div class="kpis">
          @for (widget of kpiWidgets(); track widget.id) {
            @if (cards()[widget.id]; as card) {
              <app-kpi-card [card]="card" />
            }
          }
        </div>
      }
    </div>
    @if (panelWidgets().length > 0) {
      <div class="grid">
        @for (widget of panelWidgets(); track widget.id) {
          <div [class]="'cell span-' + widget.span">
            @switch (widget.type) {
              @case ('sales') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <div class="panel-head">
                    <div>
                      <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                      <p class="panel-sub">Last {{ salesDays() }} days, bills that are not void.</p>
                    </div>
                    <div class="range" role="group" aria-label="Time range for sales">
                      @for (option of salesRangeOptions; track option) {
                        <button type="button" [attr.aria-pressed]="salesDays() === option" (click)="setSalesDays(option)">{{ option }} days</button>
                      }
                    </div>
                  </div>
                  @if (salesSeries().data; as points) {
                    <app-sales-chart [points]="points" />
                  } @else {
                    @if (salesSeries().status === 'error') {
                    <p class="pf-hint" role="status">Sales could not be loaded.</p>
                  } @else {
                    <app-skeleton kind="chart" [rows]="3" label="Loading sales." />
                  }
                  }
                </section>
              }
              @case ('top') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <div>
                    <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                    <p class="panel-sub">Last 30 days, by revenue before tax.</p>
                  </div>
                  @if (topProducts().data; as items) {
                    <app-top-products [items]="items" />
                  } @else {
                    @if (topProducts().status === 'error') {
                    <p class="pf-hint" role="status">Top products could not be loaded.</p>
                  } @else {
                    <app-skeleton kind="lines" [rows]="3" label="Loading top products." />
                  }
                  }
                </section>
              }
              @case ('target') {
                @if (salesTarget().status !== 'ready' || salesTarget().data?.target || auth.can('settings.manage')) {
                  <section class="panel" [attr.aria-labelledby]="widget.id">
                    <div>
                      <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                      <p class="panel-sub">Sales this month against your target, bills that are not void.</p>
                    </div>
                    @if (salesTarget().data; as progress) {
                      <app-target-gauge [sales]="progress"
                        [settingsLink]="auth.can('settings.manage') ? tenants.link('/home/billing-settings') : null" />
                    } @else {
                      @if (salesTarget().status === 'error') {
                    <p class="pf-hint" role="status">The target could not be loaded.</p>
                  } @else {
                    <app-skeleton kind="gauge" label="Loading the target." />
                  }
                    }
                  </section>
                }
              }
              @case ('quotes') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                  @if (quotesSummary().data; as summary) {
                    <app-quotes-panel [summary]="summary" [listLink]="tenants.link('/home/quotes')" />
                  } @else {
                    @if (quotesSummary().status === 'error') {
                    <p class="pf-hint" role="status">Quotations could not be loaded.</p>
                  } @else {
                    <app-skeleton kind="lines" [rows]="3" label="Loading quotations." />
                  }
                  }
                </section>
              }
              @case ('movements') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <div class="panel-head">
                    <div>
                      <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                      <p class="panel-sub">Last {{ months() }} months, valued at selling price.</p>
                    </div>
                    <div class="range" role="group" aria-label="Time range">
                      @for (option of rangeOptions; track option) {
                        <button type="button" [attr.aria-pressed]="months() === option" (click)="setMonths(option)">{{ option }} months</button>
                      }
                    </div>
                  </div>
                  @if (movements().data; as points) {
                    <app-movement-chart [points]="points" />
                  } @else {
                    @if (movements().status === 'error') {
                    <p class="pf-hint" role="status">The chart could not be loaded.</p>
                  } @else {
                    <app-skeleton kind="chart" [rows]="3" label="Loading the chart." />
                  }
                  }
                </section>
              }
              @case ('activity') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                  @if (activity().data; as items) {
                    <app-activity-list [items]="items" />
                  } @else {
                    @if (activity().status === 'error') {
                    <p class="pf-hint" role="status">Recent activity could not be loaded.</p>
                  } @else {
                    <app-skeleton kind="lines" [rows]="3" label="Loading recent activity." />
                  }
                  }
                </section>
              }
              @case ('attention') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                  @if (kpis().data; as counts) {
                    <app-attention-panel [out]="counts.outVariants ?? 0" [low]="counts.lowVariants ?? 0" [stockLink]="tenants.link('/home/stock')" />
                  } @else {
                    @if (kpis().status === 'error') {
                    <p class="pf-hint" role="status">Stock counts could not be loaded. Open Stock to see the list.</p>
                  } @else {
                    <app-skeleton kind="lines" [rows]="3" label="Loading stock counts." />
                  }
                  }
                </section>
              }
              @case ('soon') {
                <section class="panel" [attr.aria-labelledby]="widget.id">
                  <h2 class="panel-title" [id]="widget.id">{{ widget.title }}</h2>
                  <p class="pf-hint">{{ widget.message }}</p>
                </section>
              }
            }
          </div>
        }
      </div>
    }
    @if (shortcuts().length > 0) {
      <h2 class="pf-label">Go to</h2>
      <ul class="tiles">
        @for (item of shortcuts(); track item.id) {
          <li>
            <a class="tile" [routerLink]="tenants.link(item.path)">
              <span class="tile-icon" aria-hidden="true"><svg [pIcon]="item.icon"></svg></span>
              <span class="tile-text">
                <span class="tile-name">{{ item.label }}</span>
                <span class="tile-hint">{{ item.description }}</span>
              </span>
            </a>
          </li>
        }
      </ul>
    } @else {
      <p class="pf-hint">Your role has no pages yet. Ask an administrator to give you access.</p>
    }
  `,
  styles: `
    /* Backdrop: a faint blueprint grid and a brand-colored glow that fade out downward. Pure CSS, derived from the brand color. */
    .hero {
      --grid: light-dark(rgb(16 24 40 / 6%), rgb(255 255 255 / 5%));
      position: relative;
      isolation: isolate;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.25rem;
      margin-block-end: 1.25rem;
      &::before {
        content: '';
        position: absolute;
        inset: -1.5rem -1rem auto;
        z-index: -1;
        block-size: 13rem;
        pointer-events: none;
        background:
          radial-gradient(34rem 11rem at 6% 0, color-mix(in srgb, var(--p-primary-color) 20%, transparent), transparent 70%),
          linear-gradient(var(--grid) 1px, transparent 1px) 0 0 / 28px 28px,
          linear-gradient(90deg, var(--grid) 1px, transparent 1px) 0 0 / 28px 28px;
        mask-image: linear-gradient(180deg, #000 20%, transparent), linear-gradient(90deg, transparent, #000 3rem, #000 calc(100% - 3rem), transparent);
        mask-composite: intersect;
      }
    }
    .hero-head {
      min-inline-size: 0;
      margin: 0 0 0.5rem;
    }
    .today {
      padding: 0.1875rem 0.5rem;
      border: 1px solid var(--platform-border);
      border-radius: 999px;
      background: var(--platform-card);
      font-family: var(--platform-mono);
      font-size: 0.6875rem;
      letter-spacing: 0.04em;
      color: var(--platform-muted);
      white-space: nowrap;
    }
    .new-bill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-block-size: 2.25rem;
      padding-inline: 0.875rem;
      border-radius: var(--platform-radius-md);
      background: var(--p-primary-color);
      color: var(--p-primary-contrast-color, #1c1500);
      font-size: 0.875rem;
      font-weight: 650;
      text-decoration: none;
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--p-primary-color) 55%, transparent), 0 6px 18px -6px color-mix(in srgb, var(--p-primary-color) 65%, transparent);
      transition: background-color 120ms ease, box-shadow 120ms ease;
      &:hover {
        background: var(--p-primary-600, var(--p-primary-color));
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 3px;
      }
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr));
      gap: 0.625rem;
      min-inline-size: 0;
      margin-block-start: 0.25rem;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.75rem;
      margin-block-end: 1.5rem;
      @media (max-width: 1023.98px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      @media (max-width: 479.98px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .cell {
      min-inline-size: 0;
    }
    .span-2 {
      grid-column: span 2;
    }
    .span-4 {
      grid-column: 1 / -1;
    }
    @media (max-width: 479.98px) {
      .span-2 {
        grid-column: auto;
      }
    }
    .panel {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      gap: 0.75rem;
      block-size: 100%;
      padding: 1rem;
      border: 1px solid var(--platform-border);
      border-radius: var(--platform-radius-md);
      background: linear-gradient(180deg, color-mix(in srgb, var(--p-primary-color) 5%, var(--platform-card)), var(--platform-card) 6rem);
      box-shadow: var(--platform-shadow-card);
    }
    .panel-title {
      margin: 0;
      font-family: inherit;
      font-size: 0.875rem;
      font-weight: 650;
      letter-spacing: -0.01em;
    }
    .panel-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem 1rem;
    }
    .range {
      display: inline-flex;
      max-inline-size: 100%;
      padding: 0.125rem;
      border: 1px solid var(--platform-border);
      border-radius: var(--platform-radius-md);
      background: var(--platform-hover);
      button {
        min-block-size: 1.75rem;
        padding-inline: 0.625rem;
        border: 0;
        border-radius: var(--platform-radius-sm);
        background: transparent;
        color: var(--p-text-muted-color);
        font: inherit;
        font-size: 0.75rem;
        white-space: nowrap;
        cursor: pointer;
        &:hover {
          color: var(--p-text-color);
        }
        &[aria-pressed='true'] {
          background: var(--p-primary-color);
          color: var(--p-primary-contrast-color, #1c1500);
          font-weight: 650;
        }
        &:focus-visible {
          outline: 2px solid var(--p-primary-color);
          outline-offset: 2px;
        }
      }
    }
    .panel-sub {
      margin: 0.125rem 0 0;
      font-size: 0.75rem;
      line-height: 1.45;
      color: var(--platform-muted);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
      gap: 0.625rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .tile {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      block-size: 100%;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--platform-border);
      border-radius: var(--platform-radius-md);
      background: var(--platform-card);
      color: inherit;
      text-decoration: none;
      transition: border-color 120ms ease, box-shadow 120ms ease;
      &:hover {
        border-color: color-mix(in srgb, var(--p-primary-color) 45%, var(--platform-border));
        box-shadow: 0 8px 24px -14px color-mix(in srgb, var(--p-primary-color) 55%, transparent);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .tile-icon {
      display: grid;
      flex: none;
      place-items: center;
      inline-size: 2rem;
      block-size: 2rem;
      border-radius: var(--platform-radius-sm);
      background: color-mix(in srgb, var(--p-primary-color) 12%, var(--platform-card));
      color: var(--platform-accent);
      svg {
        inline-size: 1rem;
        block-size: 1rem;
      }
    }
    .tile-text {
      display: grid;
      gap: 0.125rem;
      min-inline-size: 0;
    }
    .tile-name {
      font-family: inherit;
      font-weight: 600;
    }
    .tile-hint {
      font-size: 0.75rem;
      line-height: 1.45;
      color: var(--p-text-muted-color);
    }
    @media (max-width: 767.98px) {
      .range button {
        min-block-size: 2.25rem;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .new-bill,
      .tile {
        transition: none;
      }
    }
  `
})
export class TenantDashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  private readonly dashboardData = inject(DashboardService);
  private readonly quotes = inject(QuotesService);
  private readonly referrals = inject(ReferralsService);
  readonly today = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
  readonly shortcuts = computed(() => availableNav(permission => this.auth.can(permission)).filter(item => item.id !== 'dashboard'));
  readonly dashboard = computed(() => resolveDashboard(permission => this.auth.can(permission)));
  readonly kpis = signal<Loadable<DashboardKpis>>(loading());
  readonly costValue = signal<Loadable<number | null>>(loading());
  readonly movements = signal<Loadable<MovementPoint[]>>(loading());
  readonly activity = signal<Loadable<ActivityItem[]>>(loading());
  readonly kpiWidgets = computed(() => this.dashboard().widgets.filter(widget => widget.type === 'kpi'));
  readonly panelWidgets = computed(() => this.dashboard().widgets.filter(widget => widget.type !== 'kpi'));
  readonly salesSummary = signal<Loadable<SalesSummary>>(loading());
  readonly salesSeries = signal<Loadable<SalesPoint[]>>(loading());
  readonly topProducts = signal<Loadable<TopProduct[]>>(loading());
  readonly salesTarget = signal<Loadable<SalesTarget>>(loading());
  readonly quotesSummary = signal<Loadable<QuotesSummary>>(loading());
  readonly referralsSummary = signal<Loadable<ReferralsSummary>>(loading());
  readonly salesRangeOptions = [7, 14, 30] as const;
  readonly salesDays = signal<number>(14);
  readonly rangeOptions = [6, 12, 24] as const;
  readonly months = signal<number>(12);
  readonly cards = computed(() => {
    const cards: Record<string, KpiCard> = {};
    for (const widget of this.dashboard().widgets) {
      if (widget.type === 'kpi' && widget.metric) {
        cards[widget.id] = this.cardFor(widget, widget.metric);
      }
    }
    return cards;
  });
  readonly greeting = computed(() => {
    const name = this.auth.profile()?.fullName?.trim();
    return name ? `Welcome, ${name}` : 'Welcome';
  });
  readonly roleIntro = computed(() => {
    const role = this.auth.profile()?.roleName?.trim();
    return role ? `Your role is ${role}.` : '';
  });

  get workspace(): string {
    const tenant = this.tenants.current();
    return tenant?.theme.appName || tenant?.name || 'HardwareDash';
  }

  ngOnInit(): void {
    for (const source of sourcesOf(this.dashboard().widgets)) {
      void this.load(source);
    }
  }

  setSalesDays(days: number): void {
    if (days !== this.salesDays()) {
      this.salesDays.set(days);
      void this.load('salesSeries');
    }
  }

  setMonths(months: number): void {
    if (months !== this.months()) {
      this.months.set(months);
      void this.load('movements');
    }
  }

  private async load(source: DashboardSource): Promise<void> {
    switch (source) {
      case 'kpis':
        return this.run(this.kpis, () => this.dashboardData.kpis());
      case 'costValue':
        return this.run(this.costValue, () => this.dashboardData.stockCostValue());
      case 'movements':
        return this.run(this.movements, () => this.dashboardData.movementSeries(this.months()));
      case 'activity':
        return this.run(this.activity, () => this.dashboardData.recentActivity(8));
      case 'salesSummary':
        return this.run(this.salesSummary, () => this.dashboardData.salesSummary());
      case 'salesSeries':
        return this.run(this.salesSeries, () => this.dashboardData.salesSeries(this.salesDays()));
      case 'salesTarget':
        return this.run(this.salesTarget, () => this.dashboardData.salesTarget());
      case 'referralsSummary':
        return this.run(this.referralsSummary, () => this.referrals.summary());
      case 'quotesSummary':
        return this.run(this.quotesSummary, () => this.quotes.summary());
      case 'topProducts':
        return this.run(this.topProducts, () => this.dashboardData.topProducts(30, 5));
    }
  }

  private async run<T>(target: { set(value: Loadable<T>): void }, read: () => Promise<T>): Promise<void> {
    try {
      target.set({ status: 'ready', data: await read() });
    } catch (error) {
      console.error('Could not load a dashboard widget.', error);
      target.set({ status: 'error', data: null });
    }
  }

  private cardFor(widget: WidgetDef, metric: KpiMetric): KpiCard {
    const stock = this.tenants.link('/home/stock');
    const counts = this.kpis().data;
    const sales = this.salesSummary().data;
    const state =
      metric === 'costValue' ? this.costValue().status
      : metric === 'salesToday' || metric === 'credit' ? this.salesSummary().status
      : metric === 'quotesPending' || metric === 'quotesApproved' ? this.quotesSummary().status
      : metric === 'referralsOwed' ? this.referralsSummary().status
      : this.kpis().status;
    const count = (value: number | null | undefined): string => (value === null || value === undefined ? '–' : formatAmount(value));
    const base = { label: widget.title, state };
    switch (metric) {
      case 'products': {
        const added = counts?.productsAdded30d ?? 0;
        return { ...base, value: count(counts?.products), icon: 'box', link: this.tenants.link('/home/products'),
          hint: added > 0 ? `${count(added)} added in the last 30 days` : 'Active products' };
      }
      case 'stockValue':
        return { ...base, value: count(counts?.stockValue), icon: 'wallet', link: stock, hint: 'On hand, at selling price' };
      case 'costValue':
        return { ...base, value: count(this.costValue().data), icon: 'dollar', link: stock, hint: 'On hand, at buy price' };
      case 'lowStock':
        return { ...base, value: count(counts?.lowVariants), icon: 'exclamation-triangle', link: stock, query: { status: 'low' },
          tone: (counts?.lowVariants ?? 0) > 0 ? 'warn' : undefined, hint: 'At or under the reorder level' };
      case 'outStock':
        return { ...base, value: count(counts?.outVariants), icon: 'ban', link: stock, query: { status: 'out' },
          tone: (counts?.outVariants ?? 0) > 0 ? 'bad' : undefined, hint: 'Nothing left in at least one location' };
      case 'salesToday':
        return { ...base, value: sales ? formatMoneyCompact(sales.salesToday) : '–', icon: 'receipt', link: this.tenants.link('/home/bills'),
          hint: sales ? `${sales.billsToday} ${sales.billsToday === 1 ? 'bill' : 'bills'} · yesterday ${formatMoneyCompact(sales.salesYesterday)}` : '' };
      case 'credit':
        return { ...base, value: sales ? formatMoneyCompact(sales.creditOutstanding) : '–', icon: 'credit-card',
          link: this.tenants.link(this.auth.can('khata.view') || this.auth.can('khata.collect') ? '/home/credit' : '/home/bills'),
          tone: (sales?.creditOutstanding ?? 0) > 0 ? 'warn' : undefined, hint: 'Owed by customers' };
      case 'quotesPending': {
        const waiting = this.quotesSummary().data;
        return { ...base, value: waiting ? String(waiting.pendingCount) : '–', icon: 'clock', link: this.tenants.link('/home/quotes'), query: { status: 'pending' },
          tone: (waiting?.pendingCount ?? 0) > 0 ? 'warn' : undefined,
          hint: waiting ? `${formatMoneyCompact(waiting.pendingValue)} in quotations` : '' };
      }
      case 'quotesApproved': {
        const ready = this.quotesSummary().data;
        return { ...base, value: ready ? String(ready.approvedCount) : '–', icon: 'check-circle', link: this.tenants.link('/home/quotes'), query: { status: 'approved' },
          hint: ready ? `${formatMoneyCompact(ready.approvedValue)} waiting to be billed` : '' };
      }
      case 'referralsOwed': {
        const owed = this.referralsSummary().data;
        return { ...base, value: owed ? formatMoneyCompact(owed.owed) : '–', icon: 'share-alt', link: this.tenants.link('/home/referrals'),
          tone: (owed?.owed ?? 0) > 0 ? 'warn' : undefined,
          hint: owed ? (owed.openBills > 0 ? `${owed.parties} ${owed.parties === 1 ? 'contractor' : 'contractors'}, ${owed.openBills} ${owed.openBills === 1 ? 'bill' : 'bills'}` : 'Nothing owed') : '' };
      }
      case 'variants':
        return { ...base, value: count(counts?.variants), icon: 'tags', link: stock, hint: 'Variants included in inventory' };
      case 'locations':
        return { ...base, value: count(counts?.locations), icon: 'map-marker', link: this.tenants.link('/home/locations'),
          hint: 'Stores and warehouses in use' };
    }
  }
}
