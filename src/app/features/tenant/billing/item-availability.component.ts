import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { PopoverModule } from '@openng/optimus-ui/popover';
import { UI } from '../../../core/ui';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
import { BillsService, ItemAvailability, SellableItem } from './bills.service';
import { formatQty } from './money';

/**
 * Popover that lists where an item is in stock, among the locations the person may use. The counter opens it from the
 * "elsewhere" button of an item that is out at the location being sold from.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-item-availability',
  imports: [PopoverModule, SkeletonComponent, ...UI],
  template: `
    <p-popover #pop styleClass="ia-popover" (onHide)="openVariantId.set(null)">
      <div class="ia" role="dialog" aria-label="Where this item is in stock">
        @if (item; as current) {
          <p class="ia-title">{{ current.productName }}{{ current.variantName ? ' ' + current.variantName : '' }}</p>
          <p class="ia-sub">In stock at your other locations</p>
          @if (loading) {
            <app-skeleton kind="table" [rows]="3" [columns]="3" label="Loading stock at the other locations." />
          } @else if (error) {
            <p class="ia-error" role="alert">{{ error }}</p>
            <p-button type="button" label="Try again" severity="secondary" [outlined]="true" size="small" (onClick)="load(current)" />
          } @else if (rows.length === 0) {
            <p class="ia-sub">It is not in stock anywhere else you can use.</p>
          } @else {
            <table class="ia-table">
              <thead>
                <tr><th scope="col">Location</th><th scope="col">Type</th><th scope="col" class="ia-num">In stock</th></tr>
              </thead>
              <tbody>
                @for (row of rows; track row.locationId) {
                  <tr>
                    <th scope="row">{{ row.locationName }}</th>
                    <td>{{ row.kind === 'warehouse' ? 'Warehouse' : 'Store' }}</td>
                    <td class="ia-num">{{ qty(row.quantity) }} {{ current.unitSymbol }}</td>
                  </tr>
                }
              </tbody>
            </table>
            <p class="ia-sub">Move stock to this location on the Stock page to sell it here.</p>
          }
        }
      </div>
    </p-popover>
  `,
  styles: `
    .ia {
      display: grid;
      gap: 0.5rem;
      min-inline-size: 16rem;
      max-inline-size: min(24rem, 86vw);
      font-size: 0.8125rem;
    }
    .ia-title {
      margin: 0;
      font-size: 0.875rem;
      font-weight: 650;
    }
    .ia-sub {
      margin: 0;
      color: var(--platform-muted, var(--p-text-muted-color));
    }
    .ia-error {
      margin: 0;
      color: var(--platform-tone-bad);
    }
    .ia-table {
      inline-size: 100%;
      border-collapse: collapse;
    }
    .ia-table th,
    .ia-table td {
      padding: 0.375rem 0.5rem;
      border-block-end: 1px solid var(--platform-border, rgba(128, 128, 128, 0.3));
      text-align: start;
      font-weight: 400;
    }
    .ia-table thead th {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--platform-muted, var(--p-text-muted-color));
      background: var(--platform-hover, transparent);
    }
    .ia-table tbody th {
      font-weight: 500;
    }
    .ia-table tbody tr:last-child > * {
      border-block-end: 0;
    }
    .ia-table .ia-num {
      text-align: end;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `
})
export class ItemAvailabilityComponent {
  private readonly bills = inject(BillsService);
  private readonly popover = viewChild.required<{ toggle(event: Event): void; hide(): void }>('pop');
  readonly qty = formatQty;
  /** The item whose popover is open, so the button that opened it can say aria-expanded. */
  readonly openVariantId = signal<string | null>(null);
  item: SellableItem | null = null;
  rows: ItemAvailability[] = [];
  loading = false;
  error: string | null = null;

  /** Opens the popover under the pressed button and loads the item's stock. Pressing the same button again closes it. */
  open(event: Event, item: SellableItem): void {
    if (this.openVariantId() === item.variantId) {
      this.popover().hide();
      return;
    }
    this.item = item;
    this.rows = [];
    this.error = null;
    this.openVariantId.set(item.variantId);
    this.popover().toggle(event);
    void this.load(item);
  }

  async load(item: SellableItem): Promise<void> {
    this.item = item;
    this.loading = true;
    this.error = null;
    try {
      const rows = await this.bills.availability(item.variantId);
      if (this.item === item) {
        this.rows = rows;
      }
    } catch (error) {
      console.error('Could not load stock at the other locations.', error);
      if (this.item === item) {
        this.rows = [];
        this.error = 'Stock at the other locations could not be loaded.';
      }
    } finally {
      if (this.item === item) {
        this.loading = false;
      }
    }
  }
}
