import { Injectable, inject, signal } from '@angular/core';
import { PlatformService, PlatformTenant } from '../platform.service';

/** Open state of the search palette, and the workspace list it searches. The list is loaded each time it opens. */
@Injectable({ providedIn: 'root' })
export class PlatformSearchService {
  private readonly platform = inject(PlatformService);

  readonly isOpen = signal(false);
  readonly tenants = signal<PlatformTenant[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);

  open(): void {
    this.isOpen.set(true);
    void this.refresh();
  }

  close(): void {
    this.isOpen.set(false);
  }

  private async refresh(): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      this.tenants.set(await this.platform.listTenants());
    } catch (error) {
      console.error('Search could not load workspaces.', error);
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
