import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { availableNav } from '../../../core/nav/tenant-nav';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { InventoryService, StockSummary } from '../inventory/inventory.service';

/**
 * First page after sign-in: a greeting and a shortcut to every page the person may open.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tenant-dashboard',
  imports: [RouterLink, PlatformPageHeaderComponent, ...UI],
  template: `
    <app-platform-page-header
      [eyebrow]="workspace"
      [heading]="greeting()"
      [intro]="roleIntro()" />
    @if (canSeeStock) {
      <section class="attention" aria-labelledby="attention-title">
        <h2 id="attention-title" class="pf-label">Needs attention</h2>
        @if (stockError()) {
          <p class="pf-hint" role="status">Stock counts could not be loaded. Open Stock to see the list.</p>
        } @else if (stock(); as counts) {
          <ul class="alerts">
            <li>
              <a class="alert" [class.is-bad]="counts.outVariants > 0" [routerLink]="tenants.link('/home/stock')" [queryParams]="{ status: 'out' }">
                <span class="alert-count">{{ counts.outVariants }}</span>
                <span class="alert-text">
                  <span class="alert-name">{{ counts.outVariants === 1 ? 'Item' : 'Items' }} out of stock</span>
                  <span class="alert-hint">Nothing left in at least one location.</span>
                </span>
              </a>
            </li>
            <li>
              <a class="alert" [class.is-warn]="counts.lowVariants > 0" [routerLink]="tenants.link('/home/stock')" [queryParams]="{ status: 'low' }">
                <span class="alert-count">{{ counts.lowVariants }}</span>
                <span class="alert-text">
                  <span class="alert-name">{{ counts.lowVariants === 1 ? 'Item' : 'Items' }} low</span>
                  <span class="alert-hint">At or under the reorder level.</span>
                </span>
              </a>
            </li>
          </ul>
        } @else {
          <p class="pf-hint" role="status">Loading stock counts.</p>
        }
      </section>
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
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 0.875rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .tile {
      display: flex;
      align-items: flex-start;
      gap: 0.875rem;
      block-size: 100%;
      padding: 1rem;
      border: 1px solid var(--platform-border);
      border-radius: 16px;
      color: inherit;
      text-decoration: none;
      &:hover {
        background: var(--platform-hover);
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
      inline-size: 2.25rem;
      block-size: 2.25rem;
      border-radius: 10px;
      background: var(--platform-hover);
      color: var(--platform-accent);
      svg {
        inline-size: 1.125rem;
        block-size: 1.125rem;
      }
    }
    .tile-text {
      display: grid;
      gap: 0.125rem;
      min-inline-size: 0;
    }
    .tile-name {
      font-family: Raleway, Roboto, sans-serif;
      font-weight: 700;
    }
    .tile-hint {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .attention {
      display: grid;
      gap: 0.5rem;
      margin-block-end: 1.5rem;
    }
    .alerts {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 0.875rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .alert {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      padding: 1rem;
      border: 1px solid var(--platform-border);
      border-radius: 16px;
      color: inherit;
      text-decoration: none;
      &:hover {
        background: var(--platform-hover);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .alert-count {
      min-inline-size: 2.5rem;
      font-family: Raleway, Roboto, sans-serif;
      font-size: 1.75rem;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
    .alert.is-bad .alert-count {
      color: var(--platform-tone-bad);
    }
    .alert.is-warn .alert-count {
      color: var(--platform-tone-warn);
    }
    .alert-text {
      display: grid;
      gap: 0.125rem;
    }
    .alert-name {
      font-weight: 600;
    }
    .alert-hint {
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
  `
})
export class TenantDashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  private readonly inventory = inject(InventoryService);
  readonly shortcuts = computed(() => availableNav(permission => this.auth.can(permission)).filter(item => item.id !== 'dashboard'));
  readonly stock = signal<StockSummary | null>(null);
  readonly stockError = signal(false);
  readonly greeting = computed(() => {
    const name = this.auth.profile()?.fullName?.trim();
    return name ? `Welcome, ${name}` : 'Welcome';
  });
  readonly roleIntro = computed(() => {
    const role = this.auth.profile()?.roleName?.trim();
    return role ? `Your role is ${role}.` : '';
  });

  get canSeeStock(): boolean {
    return this.auth.can('stock.view') || this.auth.can('stock.manage');
  }

  get workspace(): string {
    const tenant = this.tenants.current();
    return tenant?.theme.appName || tenant?.name || 'HardwareDash';
  }

  ngOnInit(): void {
    if (this.canSeeStock) {
      void this.loadStock();
    }
  }

  private async loadStock(): Promise<void> {
    try {
      this.stock.set(await this.inventory.summary());
    } catch (error) {
      console.error('Could not load stock counts.', error);
      this.stockError.set(true);
    }
  }
}
