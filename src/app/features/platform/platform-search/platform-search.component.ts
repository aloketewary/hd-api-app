import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { UI } from '../../../core/ui';
import { KIND_LABELS, PAGE_ITEMS, SearchItem, searchItems, workspaceItems } from './platform-search';
import { PlatformSearchService } from './platform-search.service';

/** Command palette: jump to a page, start "Create workspace", or find a workspace and its subscription. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-search',
  templateUrl: './platform-search.component.html',
  styleUrls: ['./platform-search.component.scss'],
  imports: [FormsModule, DialogModule, ...UI]
})
export class PlatformSearchComponent {
  readonly search = inject(PlatformSearchService);
  private readonly router = inject(Router);

  readonly kindLabels = KIND_LABELS;
  readonly query = signal('');
  readonly active = signal(0);
  readonly results = computed(() => searchItems([...PAGE_ITEMS, ...workspaceItems(this.search.tenants())], this.query()));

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
    this.query.set('');
    this.active.set(0);
    // The dialog moves focus itself on some versions, so wait for it.
    setTimeout(() => document.getElementById('platform-search-input')?.focus());
  }

  onQuery(value: string): void {
    this.query.set(value);
    this.active.set(0);
  }

  onKeydown(event: KeyboardEvent): void {
    const count = this.results().length;
    if (event.key === 'ArrowDown' && count > 0) {
      event.preventDefault();
      this.active.set((this.active() + 1) % count);
    } else if (event.key === 'ArrowUp' && count > 0) {
      event.preventDefault();
      this.active.set((this.active() - 1 + count) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = this.results()[this.active()];
      if (item) {
        void this.choose(item);
      }
    }
  }

  async choose(item: SearchItem): Promise<void> {
    this.search.close();
    await this.router.navigate([item.url], { queryParams: item.queryParams ?? {} });
  }
}
