import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TopProduct } from '../../../../core/dashboard/dashboard.service';
import { formatQuantity } from '../../inventory/inventory.service';
import { formatMoneyCompact } from './format';

/** The best sellers, each with a bar that shows its revenue against the best one. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-top-products',
  template: `
    @if (rows().length === 0) {
      <p class="empty">No sales in this period yet.</p>
    } @else {
      <ol>
        @for (row of rows(); track row.variantId; let i = $index) {
          <li>
            <span class="rank" aria-hidden="true">{{ i + 1 }}</span>
            <span class="text">
              <span class="name">{{ row.name }}</span>
              <span class="detail">{{ row.sold }} sold in {{ row.bills }} {{ row.bills === 1 ? 'bill' : 'bills' }}</span>
              <span class="bar" aria-hidden="true"><span class="fill" [style.inline-size.%]="row.share"></span></span>
            </span>
            <span class="revenue">{{ row.revenue }}</span>
          </li>
        }
      </ol>
    }
  `,
  styles: `
    ol {
      display: grid;
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      padding: 0.75rem 0.25rem;
      border-block-end: 1px solid var(--platform-border);
      &:last-child {
        border-block-end: 0;
      }
    }
    .rank {
      display: grid;
      flex: none;
      place-items: center;
      inline-size: 1.75rem;
      block-size: 1.75rem;
      border-radius: 8px;
      background: color-mix(in srgb, var(--p-primary-color) 9%, var(--platform-card));
      font-size: 0.8125rem;
      font-weight: 700;
      color: var(--p-primary-color);
    }
    .text {
      display: grid;
      flex: 1;
      gap: 0.125rem;
      min-inline-size: 0;
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
      font-size: 0.875rem;
    }
    .detail {
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
    .bar {
      display: block;
      block-size: 0.25rem;
      border-radius: 999px;
      background: color-mix(in srgb, var(--p-primary-color) 10%, var(--platform-card));
    }
    .fill {
      display: block;
      block-size: 100%;
      border-radius: 999px;
      background: var(--p-primary-color);
    }
    .revenue {
      flex: none;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .empty {
      margin: 0;
      color: var(--platform-muted);
    }
  `
})
export class TopProductsComponent {
  readonly items = input.required<readonly TopProduct[]>();
  readonly rows = computed(() => {
    const best = Math.max(...this.items().map(item => item.revenue), 0);
    return this.items().map(item => ({
      variantId: item.variantId,
      name: item.variantName ? `${item.productName} ${item.variantName}` : item.productName,
      sold: `${formatQuantity(item.quantity)} ${item.unitSymbol}`,
      bills: item.bills,
      revenue: formatMoneyCompact(item.revenue),
      share: best > 0 ? Math.max(4, Math.round((item.revenue / best) * 100)) : 0
    }));
  });
}
