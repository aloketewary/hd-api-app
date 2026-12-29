import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { AddPlatformAdminDialogComponent } from '../add-platform-admin-dialog/add-platform-admin-dialog.component';
import { PlatformPageHeaderComponent } from '../platform-page-header/platform-page-header.component';
import { avatarHue, initials } from '../platform-stats';
import { adminErrorMessage, adminStatus, filterAdmins } from '../platform-admins';
import { PlatformAdmin, PlatformService } from '../platform.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';

/** The people with platform access. Any platform admin sees the list; only a super admin changes it. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-admins',
  templateUrl: './platform-admins.component.html',
  styleUrls: ['./platform-admins.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, FormsModule, DatePipe, DialogModule, PlatformPageHeaderComponent, AddPlatformAdminDialogComponent, ...UI]
})
export class PlatformAdminsComponent implements OnInit {
  private readonly platform = inject(PlatformService);
  private readonly notifier = inject(Notifier);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly admins = signal<PlatformAdmin[]>([]);
  readonly query = signal('');
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly canManage = computed(() => this.admins().some(admin => admin.isYou && admin.isSuper));
  readonly rows = computed(() =>
    filterAdmins(this.admins(), this.query()).map(admin => ({ admin, status: adminStatus(admin) }))
  );
  /** User ids with a change in flight, so a double click cannot send two requests. */
  readonly initials = initials;
  readonly hue = avatarHue;
  readonly supers = computed(() => this.admins().filter(admin => admin.isSuper).length);
  readonly invited = computed(() => this.admins().filter(admin => !admin.lastSignInAt).length);
  readonly changing = signal<ReadonlySet<string>>(new Set());
  readonly removing = signal<PlatformAdmin | null>(null);
  addOpen = false;
  removeOpen = false;
  private addRequested = false;

  constructor() {
    // The search palette links here with ?add=1. The dialog opens once the list shows the viewer may add admins.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      if (params.get('add') === '1') {
        this.addRequested = true;
        void this.router.navigate([], { queryParams: { add: null }, queryParamsHandling: 'merge', replaceUrl: true });
        this.openRequestedDialog();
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
      this.admins.set(await this.platform.listAdmins());
    } catch (error) {
      console.error('Could not load platform admins.', error);
      this.loadError.set('Platform admins could not be loaded. Try again.');
    } finally {
      this.loading.set(false);
      this.openRequestedDialog();
    }
  }

  async toggleSuper(admin: PlatformAdmin): Promise<void> {
    if (this.changing().has(admin.userId)) {
      return;
    }
    const next = !admin.isSuper;
    this.mark(admin.userId, true);
    try {
      await this.platform.setAdminSuper(admin.userId, next);
      this.admins.update(list => list.map(row => (row.userId === admin.userId ? { ...row, isSuper: next } : row)));
      this.notifier.info(next ? `${admin.email} is now a super admin.` : `${admin.email} is now a regular admin.`);
    } catch (error) {
      console.error('Super admin change failed.', error);
      this.notifier.error(adminErrorMessage(error, `Could not change ${admin.email}. Try again.`));
      void this.load();
    } finally {
      this.mark(admin.userId, false);
    }
  }

  askRemove(admin: PlatformAdmin): void {
    this.removing.set(admin);
    this.removeOpen = true;
  }

  async confirmRemove(): Promise<void> {
    const admin = this.removing();
    if (!admin || this.changing().has(admin.userId)) {
      return;
    }
    this.mark(admin.userId, true);
    try {
      await this.platform.removeAdmin(admin.userId);
      this.admins.update(list => list.filter(row => row.userId !== admin.userId));
      this.notifier.info(`${admin.email} no longer has platform access.`);
      this.removeOpen = false;
    } catch (error) {
      console.error('Removing the platform admin failed.', error);
      this.notifier.error(adminErrorMessage(error, `Could not remove ${admin.email}. Try again.`));
      this.removeOpen = false;
      void this.load();
    } finally {
      this.mark(admin.userId, false);
    }
  }

  private openRequestedDialog(): void {
    if (this.addRequested && !this.loading() && this.admins().length > 0) {
      this.addRequested = false;
      if (this.canManage()) {
        this.addOpen = true;
      }
    }
  }

  private mark(userId: string, on: boolean): void {
    this.changing.update(current => {
      const next = new Set(current);
      if (on) {
        next.add(userId);
      } else {
        next.delete(userId);
      }
      return next;
    });
  }
}
