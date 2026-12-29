import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { AuthService } from '../../../core/auth/auth.service';
import { groupNav, availableNav } from '../../../core/nav/tenant-nav';
import { Notifier } from '../../../core/notifier.service';
import { ThemeService } from '../../../core/theme/theme.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { avatarHue, initials } from '../../platform/platform-stats';

const SIDEBAR_KEY = 'hd.tenant-sidebar';
const COMPACT_QUERY = '(max-width: 959.98px)';
/** True when the deepest active route asks for the full width (route data `wide`). */
function isWide(root: ActivatedRouteSnapshot): boolean {
  let route = root;
  while (route.firstChild) {
    route = route.firstChild;
  }
  return route.data['wide'] === true;
}

/**
 * Frame of a signed-in workspace. Same layout as the platform shell: header, collapsible grouped sidebar
 * (a drawer on narrow screens), dark mode switch and sign-out.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tenant-shell',
  templateUrl: './tenant-shell.component.html',
  styleUrls: ['./tenant-shell.component.scss'],
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DrawerModule, ...UI]
})
export class TenantShellComponent {
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);

  readonly groups = computed(() => groupNav(availableNav(permission => this.auth.can(permission))));
  readonly profileName = computed(() => this.auth.profile()?.fullName ?? '');
  readonly expanded = signal(localStorage.getItem(SIDEBAR_KEY) !== 'collapsed');
  readonly compact = signal(false);
  /** The current page uses the full width and has no outer card. */
  readonly wide = signal(false);
  drawerOpen = false;
  readonly initials = initials;
  readonly hue = avatarHue;

  constructor() {
    this.wide.set(isWide(this.router.routerState.snapshot.root));
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.wide.set(isWide(this.router.routerState.snapshot.root));
      }
    });
    if (typeof matchMedia === 'function') {
      const query = matchMedia(COMPACT_QUERY);
      this.compact.set(query.matches);
      query.addEventListener('change', event => {
        this.compact.set(event.matches);
        this.drawerOpen = false;
      });
    }
  }

  get name(): string {
    const tenant = this.tenants.current();
    return tenant?.theme.appName || tenant?.name || 'HardwareDash';
  }

  toggleSidebar(): void {
    const next = !this.expanded();
    this.expanded.set(next);
    localStorage.setItem(SIDEBAR_KEY, next ? 'expanded' : 'collapsed');
  }

  focusMain(event: Event): void {
    event.preventDefault();
    document.getElementById('tenant-main')?.focus();
  }

  async signOut(): Promise<void> {
    const loginUrl = this.tenants.link('/auth/login');
    try {
      await this.auth.signOut();
    } catch (error) {
      console.error('Sign-out failed.', error);
      this.notifier.error('Sign-out failed. Try again.');
      return;
    }
    await this.router.navigateByUrl(loginUrl);
  }
}
