import { Injectable, computed, inject, signal } from '@angular/core';
import { InventoryService, StockRow } from '../inventory/inventory.service';
/** How many notifications the bell menu previews. The notifications page lists the rest. */
export const PREVIEW_COUNT = 3;
/**
 * What needs attention: how many variants are out of stock or low, and the first few rows. Feeds the bell badge and
 * menu in the header, the notifications page and the Account panel.
 */
@Injectable({ providedIn: 'root' })
export class AttentionService {
  private readonly inventory = inject(InventoryService);
  readonly counts = signal<{ out: number; low: number } | null>(null);
  /** The first few out or low rows, out first. Empty until the first read. */
  readonly latest = signal<StockRow[]>([]);
  readonly total = computed(() => {
    const counts = this.counts();
    return counts ? counts.out + counts.low : 0;
  });
  /** Reads fresh counts and the preview rows. A failure keeps the last numbers, so a flaky network never hides the badge. */
  async refresh(): Promise<void> {
    const [summary, rows] = await Promise.allSettled([
      this.inventory.summary(),
      this.inventory.listStock({ search: '', locationId: null, status: 'attention', limit: PREVIEW_COUNT, offset: 0 })
    ]);
    if (summary.status === 'fulfilled') {
      this.counts.set({ out: summary.value.outVariants, low: summary.value.lowVariants });
    } else {
      console.error('Could not load stock alerts.', summary.reason);
    }
    if (rows.status === 'fulfilled') {
      this.latest.set(rows.value.rows);
    } else {
      console.error('Could not load the latest stock alerts.', rows.reason);
    }
  }
  reset(): void {
    this.counts.set(null);
    this.latest.set([]);
  }
}
