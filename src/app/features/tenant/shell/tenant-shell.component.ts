import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { AuthService } from '../../../core/auth/auth.service';
import { IdleSignOutService } from '../../../core/auth/idle-signout.service';
import { greetingFor } from '../../../core/greeting';
import { groupNav, availableNav, splitNav } from '../../../core/nav/tenant-nav';
import { Notifier } from '../../../core/notifier.service';
import { ThemeService } from '../../../core/theme/theme.service';
import { LocationContext } from '../../../core/tenant/location-context.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { UI } from '../../../core/ui';
import { avatarHue, initials } from '../../platform/platform-stats';
import { ConfirmDialogComponent } from '../../../shared/confirm-dialog/confirm-dialog.component';
import { AccountPanelComponent } from './account-panel/account-panel.component';
import { LocationSwitcherComponent } from './location-switcher/location-switcher.component';
import { TenantSearchComponent } from './search/tenant-search.component';
import { TenantSearchService } from './search/tenant-search.service';
import { BreadcrumbsComponent } from '../../../shared/breadcrumbs/breadcrumbs.component';
import { buildCrumbs } from '../../../shared/breadcrumbs/breadcrumbs';
import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { AttentionService } from './attention.service';
import { NotificationsMenuComponent } from './notifications-menu/notifications-menu.component';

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
  imports: [BreadcrumbsComponent, NotificationsMenuComponent, RouterOutlet, RouterLink, RouterLinkActive, DrawerModule, AccountPanelComponent, ConfirmDialogComponent, LocationSwitcherComponent, TenantSearchComponent, ...UI]
})
export class TenantShellComponent {
  readonly auth = inject(AuthService);
  readonly tenants = inject(TenantService);
  readonly theme = inject(ThemeService);
  readonly attention = inject(AttentionService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  readonly location = inject(LocationContext);
  readonly searchService = inject(TenantSearchService);
  readonly shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);

  readonly groups = computed(() => groupNav(availableNav(permission => this.auth.can(permission))));
  readonly menu = computed(() => splitNav(this.groups()));
  readonly secondaryItems = computed(() => this.menu().secondary.flatMap(group => group.items));
  readonly profileName = computed(() => this.auth.profile()?.fullName ?? '');
  readonly expanded = signal(localStorage.getItem(SIDEBAR_KEY) !== 'collapsed');
  readonly compact = signal(false);
  /** True while the router is moving to another page, which shows the thin progress bar under the header. */
  readonly navigating = signal(false);
  /** The current page uses the full width and has no outer card. */
  readonly wide = signal(false);
  /** The address the router is on, which the breadcrumb trail is built from. */
  private readonly url = signal('');
  readonly crumbs = computed(() => buildCrumbs(this.url(), this.breadcrumbs.detail()));
  drawerOpen = false;
  readonly accountOpen = signal(false);
  readonly greeting = () => greetingFor();
  readonly alertsLabel = computed(() => {
    const total = this.attention.total();
    return total > 0 ? `Alerts, ${total} ${total === 1 ? 'item needs' : 'items need'} attention` : 'Alerts, nothing needs attention';
  });
  readonly badgeText = computed(() => (this.attention.total() > 99 ? '99+' : String(this.attention.total())));
  readonly initials = initials;
  readonly hue = avatarHue;

  constructor() {
    // Starts watching for an idle screen when the workspace has set a time in Settings (Security).
    inject(IdleSignOutService);
    void this.location.load();
    if (this.canSeeStock) {
      void this.attention.refresh();
    }
    this.wide.set(isWide(this.router.routerState.snapshot.root));
    this.url.set(this.router.url);
    this.router.events.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.navigating.set(true);
        this.breadcrumbs.setDetail(null);
      } else if (event instanceof NavigationEnd) {
        this.navigating.set(false);
        this.url.set(event.urlAfterRedirects);
        this.wide.set(isWide(this.router.routerState.snapshot.root));
      } else if (event instanceof NavigationCancel || event instanceof NavigationError) {
        this.navigating.set(false);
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

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.searchService.open();
    }
  }

  get canSeeStock(): boolean {
    return this.auth.can('stock.view') || this.auth.can('stock.manage');
  }

  get canSettings(): boolean {
    return this.auth.can('settings.manage');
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
    this.attention.reset();
    await this.router.navigateByUrl(loginUrl);
  }
}
