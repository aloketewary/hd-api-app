import { Injectable, computed, inject, signal } from '@angular/core';
import { InventoryService } from '../inventory/inventory.service';

/** How many variants are out of stock or low. Feeds the alerts badge in the header and the Account panel. */
@Injectable({ providedIn: 'root' })
export class AttentionService {
  private readonly inventory = inject(InventoryService);
  readonly counts = signal<{ out: number; low: number } | null>(null);
  readonly total = computed(() => {
    const counts = this.counts();
    return counts ? counts.out + counts.low : 0;
  });

  /** Reads fresh counts. A failure keeps the last numbers, so a flaky network never hides the badge. */
  async refresh(): Promise<void> {
    try {
      const summary = await this.inventory.summary();
      this.counts.set({ out: summary.outVariants, low: summary.lowVariants });
    } catch (error) {
      console.error('Could not load stock alerts.', error);
    }
  }

  reset(): void {
    this.counts.set(null);
  }
}
