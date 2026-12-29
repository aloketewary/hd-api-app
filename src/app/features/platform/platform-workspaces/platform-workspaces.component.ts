import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { FabActionsComponent } from '../../../shared/fab-actions/fab-actions.component';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { CreateWorkspaceDialogComponent } from '../create-workspace-dialog/create-workspace-dialog.component';
import { PlatformPageHeaderComponent } from '../platform-page-header/platform-page-header.component';
import { StatusFilter, avatarHue, filterTenants, initials, summarizeTenants } from '../platform-stats';
import { PlatformService, PlatformTenant } from '../platform.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

/** All workspaces with search, a status filter, suspend and activate, and the create dialog. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-workspaces',
  templateUrl: './platform-workspaces.component.html',
  styleUrls: ['./platform-workspaces.component.scss'],
  imports: [FabActionsComponent, EmptyStateComponent, SkeletonComponent, FormsModule, DatePipe, PlatformPageHeaderComponent, CreateWorkspaceDialogComponent, ...UI]
})
export class PlatformWorkspacesComponent implements OnInit {
  private readonly platform = inject(PlatformService);
  private readonly notifier = inject(Notifier);
  private readonly confirm = inject(ConfirmService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly statusOptions: { label: string; value: StatusFilter }[] = [
    { label: 'All statuses', value: 'all' },
    { label: 'Active', value: 'active' },
    { label: 'Suspended', value: 'suspended' }
  ];

  readonly tenants = signal<PlatformTenant[]>([]);
  readonly query = signal('');
  readonly status = signal<StatusFilter>('all');
  readonly visible = computed(() => filterTenants(this.tenants(), this.query(), this.status()));
  readonly summary = computed(() => summarizeTenants(this.tenants()));
  readonly initials = initials;
  readonly hue = avatarHue;
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  /** Slugs whose status change is in flight, so a double click cannot send two requests. */
  readonly changing = signal<ReadonlySet<string>>(new Set());
  createOpen = false;

  constructor() {
    // The search palette links here with ?q=<address> to filter, or ?create=1 to open the create dialog.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const q = params.get('q');
      if (q !== null) {
        this.query.set(q);
      }
      if (params.get('create') === '1') {
        this.createOpen = true;
        void this.router.navigate([], { queryParams: { create: null }, queryParamsHandling: 'merge', replaceUrl: true });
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
      this.tenants.set(await this.platform.listTenants());
    } catch (error) {
      console.error('Could not load workspaces.', error);
      this.loadError.set('Workspaces could not be loaded. Try again.');
    } finally {
      this.loading.set(false);
    }
  }

  clearFilters(): void {
    this.query.set('');
    this.status.set('all');
  }

  async toggleStatus(tenant: PlatformTenant): Promise<void> {
    if (this.changing().has(tenant.slug)) {
      return;
    }
    const next = tenant.status === 'active' ? 'suspended' : 'active';
    const confirmed = await this.confirm.ask(
      next === 'suspended'
        ? { title: `Suspend ${tenant.name}?`, message: 'Its people are blocked from signing in until you activate it again.', confirmLabel: 'Suspend', danger: true }
        : { title: `Activate ${tenant.name}?`, message: 'Its people can sign in again.', confirmLabel: 'Activate' }
    );
    if (!confirmed) {
      return;
    }
    this.markChanging(tenant.slug, true);
    try {
      await this.platform.setStatus(tenant.slug, next);
      this.tenants.update(list => list.map(row => (row.slug === tenant.slug ? { ...row, status: next } : row)));
      this.notifier.info(next === 'suspended' ? `${tenant.name} is suspended.` : `${tenant.name} is active again.`);
    } catch (error) {
      console.error('Status change failed.', error);
      this.notifier.error(`Could not change the status of ${tenant.name}. Try again.`);
    } finally {
      this.markChanging(tenant.slug, false);
    }
  }

  private markChanging(slug: string, on: boolean): void {
    this.changing.update(current => {
      const next = new Set(current);
      if (on) {
        next.add(slug);
      } else {
        next.delete(slug);
      }
      return next;
    });
  }
}
