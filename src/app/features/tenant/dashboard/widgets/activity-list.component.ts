import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ActivityItem } from '../../../../core/dashboard/dashboard.service';
import { UI } from '../../../../core/ui';
import { formatQuantity } from '../../inventory/inventory.service';
import { whenText } from './format';

interface Row {
  id: string;
  title: string;
  detail: string;
  when: string;
  iso: string;
  icon: string;
  tone: 'in' | 'out' | 'neutral';
}

function describe(item: ActivityItem): Pick<Row, 'title' | 'icon' | 'tone'> {
  switch (item.reason) {
    case 'opening':
      return { title: 'Stock added', icon: 'plus-circle', tone: 'in' };
    case 'purchase':
      return { title: 'Stock received', icon: 'download', tone: 'in' };
    case 'sale':
      return { title: 'Stock sold', icon: 'shopping-cart', tone: 'out' };
    case 'sale_void':
      return { title: 'Sale undone', icon: 'undo', tone: 'in' };
    case 'sale_return':
      return { title: 'Returned to stock', icon: 'undo', tone: 'in' };
    case 'transfer_in':
      return { title: 'Moved in', icon: 'arrow-right-arrow-left', tone: 'neutral' };
    case 'transfer_out':
      return { title: 'Moved out', icon: 'arrow-right-arrow-left', tone: 'neutral' };
    default:
      return item.change >= 0
        ? { title: 'Count raised', icon: 'pencil', tone: 'in' }
        : { title: 'Count lowered', icon: 'pencil', tone: 'out' };
  }
}

/** The latest stock changes, newest first. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-activity-list',
  imports: [...UI],
  template: `
    @if (rows().length === 0) {
      <p class="empty">No stock changes yet.</p>
    } @else {
      <ul>
        @for (row of rows(); track row.id) {
          <li>
            <span class="icon" [class]="'tone-' + row.tone" aria-hidden="true"><svg [pIcon]="row.icon"></svg></span>
            <span class="text">
              <span class="title">{{ row.title }}</span>
              <span class="detail">{{ row.detail }}</span>
            </span>
            <time class="when" [attr.datetime]="row.iso">{{ row.when }}</time>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    ul {
      display: grid;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      min-inline-size: 0;
      padding: 0.75rem 0.25rem;
      border-block-end: 1px solid var(--platform-border);
      &:last-child {
        border-block-end: 0;
      }
    }
    .icon {
      display: grid;
      flex: none;
      place-items: center;
      inline-size: 2.125rem;
      block-size: 2.125rem;
      border-radius: 10px;
      background: color-mix(in srgb, var(--p-primary-color) 9%, var(--platform-card));
      color: var(--p-primary-color);
      svg {
        inline-size: 1rem;
        block-size: 1rem;
      }
    }
    .tone-in {
      color: var(--platform-tone-good);
    }
    .tone-out {
      color: var(--platform-tone-warn);
    }
    .text {
      display: grid;
      flex: 1;
      min-inline-size: 0;
      gap: 0.125rem;
    }
    .title {
      font-weight: 620;
      font-size: 0.875rem;
    }
    .detail {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
    .when {
      flex: none;
      font-size: 0.8125rem;
      font-variant-numeric: tabular-nums;
      color: var(--platform-muted);
    }
    .empty {
      margin: 0;
      color: var(--platform-muted);
    }
    @media (max-width: 479.98px) {
      li {
        gap: 0.625rem;
      }
      .when {
        font-size: 0.75rem;
      }
    }
  `
})
export class ActivityListComponent {
  readonly items = input.required<readonly ActivityItem[]>();

  readonly rows = computed<Row[]>(() =>
    this.items().map(item => {
      const quantity = `${formatQuantity(Math.abs(item.change))} ${item.unitSymbol}`;
      const name = item.variantName ? `${item.productName} ${item.variantName}` : item.productName;
      return {
        id: item.id,
        ...describe(item),
        detail: `${quantity} ${name} at ${item.locationName}`,
        when: whenText(item.createdAt),
        iso: item.createdAt
      };
    })
  );
}
