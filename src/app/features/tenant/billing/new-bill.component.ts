import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, inject, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Notifier } from '../../../core/notifier.service';
import { LocationContext, LocationOption } from '../../../core/tenant/location-context.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { allowsNegativeStock, quoteValidDays } from '../../../core/tenant/tenant-display';
import { UI } from '../../../core/ui';
import { PartiesService, PartyRow } from '../parties/parties.service';
import { QuotesService } from '../quotes/quotes.service';
import {
  BillsService, PaymentInput, PaymentMode, SellableItem, billErrorMessage
} from './bills.service';
import { CartTotals, LineAmounts, cartTotals, formatMoney, formatQty, lineAmounts, round2 } from './money';
import { ItemAvailabilityComponent } from './item-availability.component';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';
import { SkeletonComponent } from '../../../shared/skeleton/skeleton.component';


export interface CartLine {
  item: SellableItem;
  quantity: number | null;
  discount: number | null;
}

export interface PaymentRow {
  mode: PaymentMode;
  amount: number | null;
  reference: string;
}

/**
 * The counter. Pick a location, add items by name or code, optionally choose a customer, take payments, save. The
 * database prices the bill and checks stock and discount limits; this screen only shows what it will most likely come to.
 *
 * The same screen makes a quotation when the route says so (route data mode: 'quote'). A quotation needs a customer, takes
 * no payment, and holds no stock, so items that are out of stock can still be quoted.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-new-bill',
  templateUrl: './new-bill.component.html',
  styleUrls: ['./new-bill.component.scss'],
  imports: [SkeletonComponent, PlatformPageHeaderComponent, ItemAvailabilityComponent, FormsModule, ...UI]
})
export class NewBillComponent implements OnInit, OnDestroy {
  private readonly bills = inject(BillsService);
  private readonly parties = inject(PartiesService);
  private readonly quotes = inject(QuotesService);
  readonly locationContext = inject(LocationContext);
  /** True when this screen makes a quotation instead of a bill. */
  readonly isQuote = inject(ActivatedRoute, { optional: true })?.snapshot.data['mode'] === 'quote';
  readonly validChoices = [3, 7, 15, 30].map(days => ({ value: days, label: `${days} days` }));
  validDays = quoteValidDays(inject(TenantService).current?.()?.preferences, [3, 7, 15, 30]);
  note = '';
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly tenants = inject(TenantService);
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  readonly availability = viewChild.required(ItemAvailabilityComponent);
  readonly modes: { value: PaymentMode; label: string }[] = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    { value: 'bank', label: 'Bank transfer' }
  ];
  readonly money = formatMoney;
  readonly qty = formatQty;
  /** The location is chosen in the header switcher and shared with the other counter pages. */
  get locations(): LocationOption[] {
    return this.locationContext.locations();
  }
  get locationName(): string {
    return this.locationContext.selected()?.name ?? '';
  }
  get locationId(): string {
    return this.locationContext.selectedId();
  }
  get loadingLocations(): boolean {
    return this.locationContext.loading() || !(this.locationContext.loaded() || this.locationContext.failed());
  }
  get locationError(): string | null {
    return this.locationContext.failed() ? 'Your locations could not be loaded. Try again.' : null;
  }
  term = '';
  results: SellableItem[] = [];
  searching = false;
  searchError: string | null = null;
  private cartLines: CartLine[] = [];
  /** Items on the bill. While there are any, the header switcher is locked so stock checks stay true to one location. */
  get lines(): CartLine[] {
    return this.cartLines;
  }
  set lines(value: CartLine[]) {
    this.cartLines = value;
    this.locationContext.lock(value.length > 0 ? `Clear the ${this.isQuote ? 'quotation' : 'bill'} to change the location.` : null);
  }
  partyTerm = '';
  partyResults: PartyRow[] = [];
  party: PartyRow | null = null;
  payments: PaymentRow[] = [];
  saving = false;
  submitted = false;
  saveError: string | null = null;
  private requestId = '';
  private requestSignature = '';
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private partyTimer: ReturnType<typeof setTimeout> | undefined;
  private searchToken = 0;

  /** Searches again when the person switches location, whether from the header or from here. */
  private readonly followLocation: Subscription = this.locationContext.changed.subscribe(() => {
    this.results = [];
    void this.runSearch();
  });

  ngOnInit(): void {
    void this.loadLocations();
  }

  ngOnDestroy(): void {
    this.followLocation.unsubscribe();
    this.locationContext.lock(null);
    clearTimeout(this.searchTimer);
    clearTimeout(this.partyTimer);
  }

  get totals(): CartTotals {
    return cartTotals(this.lines.map(line => this.amounts(line)));
  }

  get paid(): number {
    return round2(this.payments.reduce((sum, payment) => sum + (payment.amount ?? 0), 0));
  }

  /** What is left after the payments. It goes on credit, which needs a customer. */
  get due(): number {
    return round2(this.totals.grandTotal - this.paid);
  }

  get itemCount(): number {
    return this.lines.length;
  }

  amounts(line: CartLine): LineAmounts {
    return lineAmounts(line.quantity ?? 0, line.item.unitPrice, line.discount ?? 0, line.item.taxRatePct);
  }

  /** Everything that stops the bill from being saved, in plain words. */
  get problems(): string[] {
    const problems: string[] = [];
    const what = this.isQuote ? 'quotation' : 'bill';
    if (this.lines.length === 0) {
      problems.push('Add at least one item.');
    }
    for (const line of this.lines) {
      const name = this.itemName(line.item);
      const quantity = line.quantity ?? 0;
      if (quantity <= 0 || quantity !== Math.round(quantity * 1000) / 1000) {
        problems.push(`${name}: enter a quantity above zero, with up to 3 decimals.`);
      } else if (!this.isQuote && !this.allowNegative && quantity > line.item.available) {
        problems.push(`${name}: only ${formatQty(line.item.available)} ${line.item.unitSymbol} here.`);
      }
      const discount = line.discount ?? 0;
      if (discount < 0 || discount > this.amounts(line).gross) {
        problems.push(`${name}: the discount cannot be more than the item total.`);
      }
    }
    if (this.isQuote) {
      if (!this.party) {
        problems.push('Choose the customer for this quotation.');
      }
      if (this.note.length > 300) {
        problems.push('The note can have 300 characters at most.');
      }
      return problems;
    }
    if (this.payments.some(payment => !payment.amount || payment.amount <= 0)) {
      problems.push('Enter an amount for every payment, or remove it.');
    }
    if (this.paid > this.totals.grandTotal) {
      problems.push('The payments are more than the ' + what + ' total.');
    }
    if (this.lines.length > 0 && this.due > 0 && !this.party) {
      problems.push('Choose a customer to leave the balance on credit, or take the full payment.');
    }
    return problems;
  }

  itemName(item: SellableItem): string {
    return item.variantName ? `${item.productName} ${item.variantName}` : item.productName;
  }

  /** True when the item is out here but in stock at another location the person may use. */
  showElsewhere(item: SellableItem): boolean {
    return item.available <= 0 && item.elsewhere > 0;
  }

  /** True when the workspace lets a bill take an item below zero stock (Settings, Stock). The database enforces it too. */
  get allowNegative(): boolean {
    return allowsNegativeStock(this.tenants.current?.()?.preferences);
  }

  canPick(item: SellableItem): boolean {
    return item.unitPrice > 0 && (this.isQuote || this.allowNegative || item.available > 0);
  }

  pickHint(item: SellableItem): string {
    if (item.unitPrice <= 0) {
      return 'No selling price';
    }
    if (item.available > 0) {
      return `${formatQty(item.available)} ${item.unitSymbol} here`;
    }
    return this.isQuote ? 'None here now' : this.allowNegative ? 'None counted here' : 'Out of stock here';
  }

  async loadLocations(): Promise<void> {
    await this.locationContext.load(true);
    if (this.locationId) {
      void this.runSearch();
    }
  }

  changeLocation(id: string): void {
    this.locationContext.select(id);
  }

  onSearch(value: string): void {
    this.term = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.runSearch(), 250);
  }

  async runSearch(): Promise<void> {
    clearTimeout(this.searchTimer);
    if (!this.locationId) {
      return;
    }
    const token = ++this.searchToken;
    this.searching = true;
    this.searchError = null;
    try {
      const items = await this.bills.searchItems(this.locationId, this.term.trim(), 20);
      if (token === this.searchToken) {
        this.results = items;
      }
    } catch (error) {
      if (token === this.searchToken) {
        console.error('Item search failed.', error);
        this.searchError = billErrorMessage(error, 'Items could not be loaded. Try again.');
        this.results = [];
      }
    } finally {
      if (token === this.searchToken) {
        this.searching = false;
      }
    }
  }

  /** Enter in the search box adds the first match, which is how a barcode scanner works. */
  onSearchEnter(event: Event): void {
    event.preventDefault();
    const first = this.results.find(item => this.canPick(item));
    if (first) {
      this.add(first);
    }
  }

  add(item: SellableItem): void {
    const existing = this.lines.find(line => line.item.variantId === item.variantId);
    if (existing) {
      existing.quantity = round3((existing.quantity ?? 0) + 1);
    } else {
      this.lines = [...this.lines, { item, quantity: 1, discount: 0 }];
    }
    this.term = '';
    void this.runSearch();
    this.searchBox()?.nativeElement.focus();
  }

  setQuantity(line: CartLine, raw: string): void {
    line.quantity = raw.trim() === '' ? null : Number(raw);
  }

  setDiscount(line: CartLine, raw: string): void {
    line.discount = raw.trim() === '' ? 0 : Number(raw);
  }

  remove(line: CartLine): void {
    this.lines = this.lines.filter(item => item !== line);
  }

  clearBill(): void {
    this.lines = [];
    this.payments = [];
    this.validDays = 7;
    this.note = '';
    this.party = null;
    this.partyTerm = '';
    this.partyResults = [];
    this.submitted = false;
    this.saveError = null;
    void this.runSearch();
  }

  onPartySearch(value: string): void {
    this.partyTerm = value;
    clearTimeout(this.partyTimer);
    if (value.trim() === '') {
      this.partyResults = [];
      return;
    }
    this.partyTimer = setTimeout(() => void this.searchParties(), 250);
  }

  async searchParties(): Promise<void> {
    try {
      const page = await this.parties.list({ search: this.partyTerm.trim(), kind: 'customer', includeInactive: false, limit: 8, offset: 0 });
      this.partyResults = page.rows;
    } catch (error) {
      console.error('Customer search failed.', error);
      this.partyResults = [];
    }
  }

  pickParty(party: PartyRow): void {
    this.party = party;
    this.partyTerm = '';
    this.partyResults = [];
  }

  clearParty(): void {
    this.party = null;
  }

  addPayment(mode: PaymentMode = 'cash', amount: number | null = null): void {
    this.payments = [...this.payments, { mode, amount, reference: '' }];
  }

  removePayment(payment: PaymentRow): void {
    this.payments = this.payments.filter(item => item !== payment);
  }

  setPaymentAmount(payment: PaymentRow, raw: string): void {
    payment.amount = raw.trim() === '' ? null : Number(raw);
  }

  /** One payment for everything that is still due. */
  payRest(mode: PaymentMode = 'cash'): void {
    if (this.due > 0) {
      this.addPayment(mode, this.due);
    }
  }

  async save(): Promise<void> {
    if (this.saving) {
      return;
    }
    this.submitted = true;
    this.saveError = null;
    if (this.problems.length > 0) {
      return;
    }
    const lines = this.lines.map(line => ({ variantId: line.item.variantId, quantity: line.quantity ?? 0, discount: round2(line.discount ?? 0) }));
    const payments: PaymentInput[] = this.isQuote
      ? []
      : this.payments.map(payment => ({ mode: payment.mode, amount: round2(payment.amount ?? 0), reference: payment.reference.trim() }));
    // The same request id is reused only while the document is exactly the same, so a retry after a lost answer cannot
    // return an older one, and an edited one never matches one that was already made.
    const signature = JSON.stringify({
      quote: this.isQuote, locationId: this.locationId, partyId: this.party?.id ?? null, lines, payments,
      validDays: this.validDays, note: this.note.trim()
    });
    if (signature !== this.requestSignature || !this.requestId) {
      this.requestSignature = signature;
      this.requestId = crypto.randomUUID();
    }
    this.saving = true;
    try {
      if (this.isQuote) {
        const id = await this.quotes.create({
          requestId: this.requestId, locationId: this.locationId, partyId: this.party?.id ?? '', lines,
          validDays: this.validDays, note: this.note.trim()
        });
        this.afterSave();
        this.notifier.info('The quotation was saved.');
        await this.router.navigateByUrl(this.tenants.link(`/home/quotes/${id}`));
      } else {
        const id = await this.bills.create({
          requestId: this.requestId, locationId: this.locationId, partyId: this.party?.id ?? null, lines, payments
        });
        this.afterSave();
        this.notifier.info('The bill was saved.');
        await this.router.navigateByUrl(this.tenants.link(`/home/bills/${id}`));
      }
    } catch (error) {
      console.error('Saving failed.', error);
      this.saveError = billErrorMessage(error, this.isQuote ? 'The quotation could not be saved. Try again.' : undefined);
    } finally {
      this.saving = false;
    }
  }

  private afterSave(): void {
    this.requestId = '';
    this.requestSignature = '';
    this.clearBill();
  }
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;
