import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { UI } from '../../../../core/ui';
import { KIND_LABELS, TenantSearchItem } from './tenant-search';
import { TenantSearchService } from './tenant-search.service';

/**
 * Command palette for a workspace. Opens with Cmd+K or Ctrl+K from anywhere, or from the header button. Arrow keys move,
 * Enter opens the highlighted result, Escape closes.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-tenant-search',
  templateUrl: './tenant-search.component.html',
  styleUrls: ['../../../platform/platform-search/platform-search.component.scss'],
  imports: [FormsModule, DialogModule, ...UI]
})
export class TenantSearchComponent {
  readonly search = inject(TenantSearchService);
  private readonly router = inject(Router);
  readonly kindLabels = KIND_LABELS;
  readonly active = signal(0);
  readonly results = this.search.results;
  readonly status = computed(() => {
    if (this.search.searching()) {
      return 'Searching.';
    }
    if (this.results().length === 0) {
      return `Nothing matches "${this.search.query().trim()}".`;
    }
    if (this.search.failed()) {
      return 'Some results could not be loaded. Pages and actions still work.';
    }
    const count = this.results().length;
    return `${count} ${count === 1 ? 'result' : 'results'}.`;
  });

  get visible(): boolean {
    return this.search.isOpen();
  }
  set visible(open: boolean) {
    if (open) {
      this.search.open();
    } else {
      this.search.close();
    }
  }

  onShow(): void {
    this.active.set(0);
    // The dialog moves focus itself on some versions, so wait for it.
    setTimeout(() => document.getElementById('tenant-search-input')?.focus());
  }

  onQuery(value: string): void {
    this.search.setQuery(value);
    this.active.set(0);
  }

  onKeydown(event: KeyboardEvent): void {
    const count = this.results().length;
    if (event.key === 'ArrowDown' && count > 0) {
      event.preventDefault();
      this.active.set((this.active() + 1) % count);
      this.scrollToActive();
    } else if (event.key === 'ArrowUp' && count > 0) {
      event.preventDefault();
      this.active.set((this.active() - 1 + count) % count);
      this.scrollToActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = this.results()[this.active()];
      if (item) {
        void this.choose(item);
      }
    }
  }

  async choose(item: TenantSearchItem): Promise<void> {
    this.search.close();
    if (item.run) {
      item.run();
      return;
    }
    await this.router.navigate([item.url], { queryParams: item.queryParams ?? {} });
  }

  private scrollToActive(): void {
    setTimeout(() => document.getElementById('tenant-search-option-' + this.active())?.scrollIntoView({ block: 'nearest' }));
  }
}
