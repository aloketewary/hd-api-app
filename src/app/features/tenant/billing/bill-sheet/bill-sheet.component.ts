import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { formatShortDate } from '../../../../core/format/display-format';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { documentText, letterhead } from '../../../../core/tenant/tenant-display';
import { BillFormat } from '../bill-formats';
import { BillDetail, PaymentMode } from '../bills.service';
import { formatMoney, formatQty, formatStamp } from '../money';
const MODE_LABEL: Record<PaymentMode, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };
/**
 * A bill drawn in one of the bill formats: an invoice for A4 and A5 sheets, a narrow receipt for thermal rolls, or plain
 * monospaced text for dot matrix stationery. The same sheet is what the person sees on screen and what is printed.
 * The business name, address, footer and terms come from the workspace's settings.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-bill-sheet',
  templateUrl: './bill-sheet.component.html',
  styleUrls: ['./bill-sheet.component.scss'],
  imports: [NgTemplateOutlet]
})
export class BillSheetComponent {
  private readonly tenants = inject(TenantService);
  readonly bill = input.required<BillDetail>();
  readonly format = input.required<BillFormat>();
  readonly money = formatMoney;
  readonly qty = formatQty;
  readonly stamp = formatStamp;
  readonly shortDate = formatShortDate;
  readonly head = computed(() => letterhead(this.tenants.current()?.preferences));
  readonly text = computed(() => documentText(this.tenants.current()?.preferences));
  readonly place = computed(() => {
    const location = this.bill().location;
    return [location.name, location.address, location.city].filter(Boolean).join(', ');
  });
  readonly partyAddress = computed(() => {
    const party = this.bill().party;
    return party ? [party.address, party.city].filter(part => part !== '').join(', ') : '';
  });
  /** Narrow rolls get smaller type. */
  readonly narrow = computed(() => this.format().id === 'thermal-58');
  modeLabel(mode: PaymentMode): string {
    return MODE_LABEL[mode] ?? mode;
  }
  itemName(item: { productName: string; variantName: string }): string {
    return item.variantName ? `${item.productName} ${item.variantName}` : item.productName;
  }
}
