import { BreadcrumbService } from '../../../shared/breadcrumbs/breadcrumb.service';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { documentText, letterhead } from '../../../core/tenant/tenant-display';
import { UI } from '../../../core/ui';
import { PaymentMode } from '../billing/bills.service';
import { formatMoney, formatQty, formatStamp } from '../billing/money';
import { printSheet } from '../billing/print-sheet';
import { CreditNoteDetail, ReturnsService } from './returns.service';
import { EmptyStateComponent } from '../../../shared/empty-state/empty-state.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';
const MODE_LABEL: Record<PaymentMode, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank transfer' };
/** One credit note: what was taken back, what it cancelled and what was paid back. Printable like a bill. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-credit-note',
  templateUrl: './credit-note.component.html',
  styleUrls: ['./credit-note.component.scss'],
  imports: [EmptyStateComponent, SkeletonComponent, RouterLink, ...UI]
})
export class CreditNoteComponent implements OnInit {
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly returns = inject(ReturnsService);
  private readonly route = inject(ActivatedRoute);
  readonly tenants = inject(TenantService);
  /** What the business prints under its name, from the Business tab of Settings. */
  get letterhead(): { address: string; contact: string } {
    return letterhead(this.tenants.current()?.preferences);
  }
  /** The footer line and the terms from the Documents tab of Settings. */
  get text(): { footer: string; terms: string } {
    return documentText(this.tenants.current()?.preferences);
  }
  readonly money = formatMoney;
  readonly qty = formatQty;
  readonly stamp = formatStamp;
  note: CreditNoteDetail | null = null;
  loading = true;
  loadError: string | null = null;
  notFound = false;

  modeLabel(mode: PaymentMode | null): string {
    return mode ? (MODE_LABEL[mode] ?? mode) : '';
  }

  place(): string {
    const location = this.note?.location;
    return location ? [location.name, location.address, location.city].filter(Boolean).join(', ') : '';
  }

  partyAddress(): string {
    const party = this.note?.party;
    return party ? [party.address, party.city].filter(text => text !== '').join(', ') : '';
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    this.notFound = false;
    try {
      const note = await this.returns.get(this.route.snapshot.paramMap.get('id') ?? '');
      this.note = note;
      this.breadcrumbs.setDetail(note?.number ?? null);
      this.notFound = note === null;
    } catch (error) {
      console.error('Could not load the credit note.', error);
      this.loadError = 'The credit note could not be loaded. Try again.';
    } finally {
      this.loading = false;
    }
  }

  print(kind: 'a4' | 'receipt'): void {
    printSheet(kind);
  }
}
