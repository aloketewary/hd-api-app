import { ChangeDetectionStrategy, Component, OnChanges, OnInit, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Notifier } from '../../../core/notifier.service';
import { UI } from '../../../core/ui';
import { billErrorMessage } from '../billing/bills.service';
import { formatMoney, round2 } from '../billing/money';
import { PartiesService, PartyRow } from '../parties/parties.service';
import { QuoteDetail, QuotesService } from './quotes.service';
interface MarkupRow {
  lineNo: number;
  name: string;
  quantity: number;
  unitSymbol: string;
  basePrice: number;
  /** What the person typed, per unit. */
  markup: string;
}
/**
 * The private referral side of a quotation: who is owed a fee and how much is added to each unit price. Only people who hold a
 * referral permission get this panel. The customer sees the final prices and nothing else, on screen and in print.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-quote-referral',
  imports: [FormsModule, ...UI],
  template: `
    @let referral = quote().referral;
    @if (referral) {
      <section class="qr bd-noprint" aria-labelledby="qrTitle">
        <h2 id="qrTitle" class="qr-title">Referral fee (private)</h2>
        @if (!editable()) {
          <p class="qr-hint">
            @if (referral.referrer && referral.markupTotal > 0) {
              {{ referral.referrer.name }} is owed <strong>{{ money(referral.markupTotal) }}</strong>, added to the item prices. It is paid once the bill is made.
            } @else {
              No referral fee is set on this quotation.
            }
          </p>
        } @else {
          <p class="qr-hint">A markup is added to a unit price. The customer, the printed quotation and the bill show only the final price.</p>
          @if (error) {
            <div class="qr-banner" role="alert">{{ error }}</div>
          }
          <div class="qr-field">
            <label for="qrReferrer">Contractor owed the fee</label>
            <select id="qrReferrer" class="qr-select" [(ngModel)]="referrerId">
              <option value="">No referral fee</option>
              @for (contractor of contractors; track contractor.id) {
                <option [value]="contractor.id">{{ contractor.name }}{{ contractor.phone ? ' (' + contractor.phone + ')' : '' }}</option>
              }
            </select>
          </div>
          <div class="qr-scroll">
            <table class="qr-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col" class="qr-num">Price</th>
                  <th scope="col">Markup per unit</th>
                  <th scope="col" class="qr-num">Customer pays per unit</th>
                  <th scope="col" class="qr-num">Fee</th>
                </tr>
              </thead>
              <tbody>
                @for (row of rows; track row.lineNo; let i = $index) {
                  <tr>
                    <td>{{ row.name }}</td>
                    <td class="qr-num" data-label="Price">{{ money(row.basePrice) }}</td>
                    <td data-label="Markup per unit">
                      <input pInputText class="qr-input" type="text" inputmode="decimal" autocomplete="off" [id]="'qrMarkup' + i"
                        [(ngModel)]="row.markup" [attr.aria-label]="'Markup per ' + row.unitSymbol + ' on ' + row.name"
                        [attr.aria-invalid]="rowError(row) ? 'true' : null" />
                      @if (rowError(row); as message) {
                        <small class="qr-error">{{ message }}</small>
                      }
                    </td>
                    <td class="qr-num" data-label="Customer pays per unit">{{ money(row.basePrice + markupOf(row)) }}</td>
                    <td class="qr-num" data-label="Fee">{{ markupOf(row) > 0 ? money(markupOf(row) * row.quantity) : '-' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="qr-total">Fee in all <strong>{{ money(total) }}</strong></p>
          <div class="qr-actions">
            <p-button type="button" label="Remove the fee" severity="secondary" [disabled]="saving || (!referral.referrer && referral.markupTotal === 0)" (onClick)="clear()" />
            <p-button type="button" [label]="saving ? 'Saving...' : 'Save the fee'" [disabled]="saving || problems.length > 0" (onClick)="save()" />
          </div>
          @if (problems.length > 0 && touched) {
            <ul class="qr-problems" role="alert">
              @for (problem of problems; track problem) {
                <li>{{ problem }}</li>
              }
            </ul>
          }
        }
      </section>
    }
  `,
  styles: `
    .qr {
      display: grid;
      gap: 0.75rem;
      padding: 1rem;
      border: 1px dashed var(--platform-border);
      border-radius: 12px;
      background: var(--platform-card);
    }
    .qr-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
    }
    .qr-hint,
    .qr-total {
      margin: 0;
      color: var(--p-text-muted-color);
    }
    .qr-total {
      justify-self: end;
    }
    .qr-banner {
      border: 1px solid currentColor;
      border-radius: 8px;
      padding: 0.5rem 0.75rem;
      color: var(--platform-tone-bad);
    }
    .qr-field {
      display: grid;
      gap: 0.375rem;
      max-inline-size: 24rem;
    }
    .qr-select {
      min-block-size: 2.5rem;
      padding: 0 0.75rem;
      border: 1px solid var(--platform-border);
      border-radius: 8px;
      background: var(--platform-card);
      color: inherit;
      font: inherit;
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .qr-scroll {
      overflow-x: auto;
    }
    .qr-table {
      inline-size: 100%;
      border-collapse: collapse;
      th,
      td {
        padding: 0.5rem;
        border-block-end: 1px solid var(--platform-border);
        text-align: start;
        vertical-align: top;
      }
      th {
        font-size: 0.8125rem;
        font-weight: 500;
        color: var(--p-text-muted-color);
      }
    }
    .qr-num {
      text-align: end !important;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .qr-input {
      inline-size: 7rem;
      text-align: end;
      font-variant-numeric: tabular-nums;
    }
    .qr-error {
      display: block;
      margin-block-start: 0.25rem;
      color: var(--platform-tone-bad);
    }
    .qr-problems {
      margin: 0;
      padding-inline-start: 1.25rem;
      color: var(--platform-tone-bad);
    }
    .qr-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    @media (max-width: 639.98px) {
      .qr-table {
        thead {
          display: none;
        }
        tbody tr {
          display: grid;
          gap: 0.25rem;
          padding: 0.75rem 0;
          border-block-end: 1px solid var(--platform-border);
        }
        tbody td {
          display: block;
          padding: 0;
          border: 0;
          text-align: start !important;
        }
        tbody td[data-label]::before {
          content: attr(data-label) ': ';
          color: var(--p-text-muted-color);
          font-size: 0.8125rem;
        }
      }
    }
  `
})
export class QuoteReferralComponent implements OnInit, OnChanges {
  private readonly quotes = inject(QuotesService);
  private readonly parties = inject(PartiesService);
  private readonly notifier = inject(Notifier);
  readonly quote = input.required<QuoteDetail>();
  /** True while the quotation waits for approval and the person may set referral fees. */
  readonly editable = input(false);
  /** Fires after the fee was saved, so the page can reload the quotation with its new prices. */
  readonly saved = output<void>();
  readonly money = formatMoney;
  contractors: PartyRow[] = [];
  referrerId = '';
  rows: MarkupRow[] = [];
  saving = false;
  touched = false;
  error: string | null = null;

  ngOnInit(): void {
    this.reset();
    void this.loadContractors();
  }

  ngOnChanges(): void {
    this.reset();
  }

  private reset(): void {
    const quote = this.quote();
    const referral = quote.referral;
    this.referrerId = referral?.referrer?.id ?? '';
    this.rows = (referral?.lines ?? []).map(line => {
      const item = quote.items.find(candidate => candidate.lineNo === line.lineNo);
      return {
        lineNo: line.lineNo,
        name: item ? item.productName + (item.variantName ? ' ' + item.variantName : '') : `Line ${line.lineNo}`,
        quantity: line.quantity,
        unitSymbol: item?.unitSymbol ?? '',
        basePrice: line.baseUnitPrice,
        markup: line.markupUnit > 0 ? String(line.markupUnit) : ''
      };
    });
    this.error = null;
    this.touched = false;
  }

  private async loadContractors(): Promise<void> {
    if (!this.editable()) {
      return;
    }
    try {
      const page = await this.parties.list({ search: '', kind: 'contractor', includeInactive: false, limit: 200, offset: 0 });
      this.contractors = page.rows.filter(row => row.isActive);
    } catch (error) {
      console.error('Could not load contractors.', error);
      this.error = 'Contractors could not be loaded. Reload the page.';
    }
  }

  /** The markup typed on a row, 0 when empty or not a number. */
  markupOf(row: MarkupRow): number {
    const value = Number(row.markup.trim().replace(/,/g, ''));
    return row.markup.trim() === '' || !Number.isFinite(value) || value < 0 ? 0 : round2(value);
  }

  rowError(row: MarkupRow): string | null {
    if (row.markup.trim() === '') {
      return null;
    }
    const value = Number(row.markup.trim().replace(/,/g, ''));
    if (!Number.isFinite(value) || value < 0) {
      return 'Enter an amount of 0 or more.';
    }
    if (value > row.basePrice) {
      return `At most the price (${formatMoney(row.basePrice)}).`;
    }
    return null;
  }

  get total(): number {
    return round2(this.rows.reduce((sum, row) => sum + this.markupOf(row) * row.quantity, 0));
  }

  get problems(): string[] {
    const problems: string[] = [];
    if (this.rows.some(row => this.rowError(row) !== null)) {
      problems.push('Fix the markups marked in red.');
    }
    if (this.total > 0 && this.referrerId === '') {
      problems.push('Choose the contractor who is owed the fee.');
    }
    return problems;
  }

  async clear(): Promise<void> {
    for (const row of this.rows) {
      row.markup = '';
    }
    this.referrerId = '';
    await this.save();
  }

  async save(): Promise<void> {
    this.touched = true;
    if (this.saving || this.problems.length > 0) {
      return;
    }
    this.saving = true;
    this.error = null;
    try {
      const markups = this.rows.filter(row => this.markupOf(row) > 0).map(row => ({ lineNo: row.lineNo, markupPerUnit: this.markupOf(row) }));
      await this.quotes.setReferral(this.quote().id, this.referrerId || null, markups);
      this.notifier.info('The referral fee was saved and the quotation prices were updated.');
      this.saved.emit();
    } catch (error) {
      console.error('Saving the referral fee failed.', error);
      this.error = billErrorMessage(error, 'The referral fee could not be saved. Try again.');
    } finally {
      this.saving = false;
    }
  }
}
