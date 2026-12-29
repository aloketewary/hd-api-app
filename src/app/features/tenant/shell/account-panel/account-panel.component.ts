import { ChangeDetectionStrategy, Component, computed, effect, inject, model, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { AuthService } from '../../../../core/auth/auth.service';
import { ActivityItem, DashboardService } from '../../../../core/dashboard/dashboard.service';
import { greetingFor } from '../../../../core/greeting';
import { ThemeService } from '../../../../core/theme/theme.service';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { UI } from '../../../../core/ui';
import { ActivityListComponent } from '../../dashboard/widgets/activity-list.component';
import { AttentionPanelComponent } from '../../dashboard/widgets/attention-panel.component';
import { avatarHue, initials } from '../../../platform/platform-stats';
import { AttentionService } from '../attention.service';

/**
 * Opens from the avatar in the header, on every screen size. Holds the person's profile, stock alerts, the latest
 * activity, workspace settings, dark mode and sign out. It loads its data only while open.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-account-panel',
  imports: [RouterLink, DrawerModule, ActivityListComponent, AttentionPanelComponent, ...UI],
  template: `
    <p-drawer [visible]="open()" (visibleChange)="open.set($event)" position="right" header="Account" [style]="{ width: 'min(24rem, 100vw)' }">
      <div class="body" (click)="closeOnLink($event)">
        @if (person(); as name) {
          <a class="profile" [routerLink]="tenants.link('/home/profile')">
            <span class="pf-avatar" aria-hidden="true" [style.--hue]="hue(name)">{{ initials(name) }}</span>
            <span class="who">
              <span class="hello">{{ greeting }}</span>
              <span class="name">{{ name }}</span>
              @if (role(); as roleName) {
                <span class="role">{{ roleName }}</span>
              }
            </span>
            <svg class="go" pIcon="chevron-right" aria-hidden="true"></svg>
          </a>
        }
        @if (canSeeStock) {
          <section aria-labelledby="account-alerts">
            <h2 id="account-alerts" class="heading">Alerts</h2>
            @if (attention.counts(); as counts) {
              <app-attention-panel [out]="counts.out" [low]="counts.low" [stockLink]="tenants.link('/home/stock')" />
            } @else {
              <p class="hint" role="status">Loading alerts.</p>
            }
          </section>
          <section aria-labelledby="account-activity">
            <h2 id="account-activity" class="heading">Recent activity</h2>
            @if (activity(); as items) {
              <app-activity-list [items]="items" />
            } @else {
              <p class="hint" role="status">{{ activityFailed() ? 'Recent activity could not be loaded.' : 'Loading recent activity.' }}</p>
            }
          </section>
        }
        <nav class="actions" aria-label="Account actions">
          @if (canSettings) {
            <a class="row" [routerLink]="tenants.link('/home/settings')">
              <svg pIcon="cog" aria-hidden="true"></svg>
              <span class="row-text"><span class="row-title">Workspace settings</span><span class="row-hint">Name, colour and logo</span></span>
            </a>
          }
          <button type="button" class="row" [attr.aria-pressed]="theme.dark()" (click)="theme.toggle()">
            <svg [pIcon]="theme.dark() ? 'sun' : 'moon'" aria-hidden="true"></svg>
            <span class="row-text"><span class="row-title">Dark mode</span><span class="row-hint">{{ theme.dark() ? 'On' : 'Off' }}</span></span>
          </button>
          <button type="button" class="row" (click)="signOut.emit()">
            <svg pIcon="sign-out" aria-hidden="true"></svg>
            <span class="row-text"><span class="row-title">Sign out</span></span>
          </button>
        </nav>
      </div>
    </p-drawer>
  `,
  styles: `
    .body {
      display: grid;
      gap: 1.25rem;
    }
    .profile {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem;
      border: 1px solid var(--platform-border);
      border-radius: 14px;
      color: inherit;
      text-decoration: none;
      &:hover {
        background: var(--platform-hover);
      }
      &:focus-visible,
      .row:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .pf-avatar {
      inline-size: 2.75rem;
      block-size: 2.75rem;
      border-radius: 50%;
      font-size: 0.875rem;
    }
    .who {
      display: grid;
      flex: 1;
      min-inline-size: 0;
    }
    .hello,
    .role {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: Raleway, Roboto, sans-serif;
      font-weight: 700;
    }
    .go {
      flex: none;
      inline-size: 0.875rem;
      block-size: 0.875rem;
      color: var(--p-text-muted-color);
    }
    .heading {
      margin: 0 0 0.5rem;
      font-family: var(--platform-mono);
      font-size: 0.72rem;
      font-weight: 400;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--p-text-muted-color);
    }
    .hint {
      margin: 0;
      color: var(--p-text-muted-color);
    }
    .actions {
      display: grid;
      gap: 0.25rem;
      padding-block-start: 0.75rem;
      border-block-start: 1px solid var(--platform-border);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      inline-size: 100%;
      min-block-size: 2.75rem;
      padding: 0.5rem 0.75rem;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      text-decoration: none;
      cursor: pointer;
      &:hover {
        background: var(--platform-hover);
      }
      svg {
        flex: none;
        inline-size: 1.125rem;
        block-size: 1.125rem;
        color: var(--p-text-muted-color);
      }
    }
    .row-text {
      display: grid;
    }
    .row-title {
      font-weight: 500;
    }
    .row-hint {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
  `
})
export class AccountPanelComponent {
  readonly open = model(false);
  readonly signOut = output<void>();
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  readonly theme = inject(ThemeService);
  readonly attention = inject(AttentionService);
  private readonly data = inject(DashboardService);
  readonly activity = signal<ActivityItem[] | null>(null);
  readonly activityFailed = signal(false);
  readonly person = computed(() => this.auth.profile()?.fullName?.trim() ?? '');
  readonly role = computed(() => this.auth.profile()?.roleName?.trim() ?? '');
  readonly hue = avatarHue;
  readonly initials = initials;
  greeting = greetingFor();

  constructor() {
    effect(() => {
      if (this.open()) {
        untracked(() => {
          this.greeting = greetingFor();
          void this.load();
        });
      }
    });
  }

  get canSeeStock(): boolean {
    return this.auth.can('stock.view') || this.auth.can('stock.manage');
  }

  get canSettings(): boolean {
    return this.auth.can('settings.manage');
  }

  /** Following a link closes the panel. */
  closeOnLink(event: Event): void {
    if ((event.target as HTMLElement).closest('a[href]')) {
      this.open.set(false);
    }
  }

  private async load(): Promise<void> {
    if (!this.canSeeStock) {
      return;
    }
    this.activityFailed.set(false);
    const [, activity] = await Promise.allSettled([this.attention.refresh(), this.data.recentActivity(5)]);
    if (activity.status === 'fulfilled') {
      this.activity.set(activity.value);
    } else {
      console.error('Could not load recent activity.', activity.reason);
      this.activityFailed.set(true);
    }
  }
}
