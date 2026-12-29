import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { availableNav } from '../../../core/nav/tenant-nav';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';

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
      [heading]="'Welcome, ' + (auth.profile()?.fullName ?? '')"
      [intro]="'Your role is ' + (auth.profile()?.roleName ?? '') + '.'" />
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
  `
})
export class TenantDashboardComponent {
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  readonly shortcuts = computed(() => availableNav(permission => this.auth.can(permission)).filter(item => item.id !== 'dashboard'));

  get workspace(): string {
    const tenant = this.tenants.current();
    return tenant?.theme.appName || tenant?.name || 'HardwareDash';
  }
}
