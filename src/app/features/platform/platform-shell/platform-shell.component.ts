import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { Notifier } from '../../../core/notifier.service';
import { ConfirmDialogComponent } from '../../../shared/confirm-dialog/confirm-dialog.component';
import { UI } from '../../../core/ui';
import { PlatformAccountPanelComponent } from '../platform-account-panel/platform-account-panel.component';
import { PlatformSearchComponent } from '../platform-search/platform-search.component';
import { PlatformSearchService } from '../platform-search/platform-search.service';
import { avatarHue, initials } from '../platform-stats';
import { PlatformAdmin, PlatformService } from '../platform.service';

const SIDEBAR_KEY = 'hd.platform-sidebar';
const COMPACT_QUERY = '(max-width: 959.98px)';

interface NavItem {
  label: string;
  path: string;
  icon: string;
}

interface NavGroup {
  label: string | null;
  items: NavItem[];
}

/**
 * Frame of the platform pages: header, collapsible sidebar (a drawer on narrow screens), and the page outlet.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-shell',
  templateUrl: './platform-shell.component.html',
  styleUrls: ['./platform-shell.component.scss'],
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DrawerModule, PlatformSearchComponent, ConfirmDialogComponent, PlatformAccountPanelComponent, ...UI]
})
export class PlatformShellComponent {
  private readonly platform = inject(PlatformService);
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);

  readonly groups: NavGroup[] = [
    { label: null, items: [{ label: 'Overview', path: '/platform/dashboard', icon: 'th-large' }] },
    {
      label: 'Tenants',
      items: [
        { label: 'Workspaces', path: '/platform/workspaces', icon: 'building' },
        { label: 'Subscriptions', path: '/platform/subscriptions', icon: 'credit-card' }
      ]
    },
    {
      label: 'Platform',
      items: [{ label: 'Platform admins', path: '/platform/admins', icon: 'shield' }]
    }
  ];
  /** Overview and tenants form the main menu. Platform administration sits apart at the foot, like the workspace Manage menu. */
  readonly primary = this.groups.slice(0, 2);
  readonly secondary = this.groups[2];
  readonly searchService = inject(PlatformSearchService);
  readonly shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  readonly expanded = signal(localStorage.getItem(SIDEBAR_KEY) !== 'collapsed');
  readonly compact = signal(false);
  drawerOpen = false;
  readonly accountOpen = signal(false);
  /** The signed-in platform admin, for the avatar and account panel. Stays null if the list cannot be read. */
  readonly me = signal<PlatformAdmin | null>(null);
  readonly initials = initials;
  readonly hue = avatarHue;

  constructor() {
    void this.loadMe();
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
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.searchService.open();
    }
  }

  private async loadMe(): Promise<void> {
    try {
      this.me.set((await this.platform.listAdmins()).find(admin => admin.isYou) ?? null);
    } catch (error) {
      console.error('Could not load the signed-in admin.', error);
    }
  }
  toggleSidebar(): void {
    const next = !this.expanded();
    this.expanded.set(next);
    localStorage.setItem(SIDEBAR_KEY, next ? 'expanded' : 'collapsed');
  }

  focusMain(event: Event): void {
    event.preventDefault();
    document.getElementById('platform-main')?.focus();
  }

  async signOut(): Promise<void> {
    try {
      await this.platform.signOut();
    } catch (error) {
      console.error('Sign-out failed.', error);
      this.notifier.error('Sign-out failed. Try again.');
      return;
    }
    await this.router.navigate(['/platform/login']);
  }
}
