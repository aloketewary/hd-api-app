import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../../core/auth/auth.service';
import { LocationContext } from '../../../../core/tenant/location-context.service';
import { availableNav } from '../../../../core/nav/tenant-nav';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { ThemeService } from '../../../../core/theme/theme.service';
import { BillsService } from '../../billing/bills.service';
import { formatMoney } from '../../billing/money';
import { PartiesService } from '../../parties/parties.service';
import { ProductsService } from '../../products/products.service';
import { TenantSearchItem, searchLocal } from './tenant-search';

const MIN_REMOTE = 2;
const REMOTE_LIMIT = 5;
const DEBOUNCE_MS = 250;

/**
 * The workspace search palette (Cmd+K). It offers the pages the person may open and a few actions straight away, and looks up
 * products, contacts and bills in the database as they type. Each lookup is only made when the person's role may read it,
 * and one that fails is skipped, so pages and actions always work.
 */
@Injectable({ providedIn: 'root' })
export class TenantSearchService {
  private readonly auth = inject(AuthService);
  private readonly tenants = inject(TenantService);
  private readonly theme = inject(ThemeService);
  private readonly location = inject(LocationContext);
  private readonly products = inject(ProductsService);
  private readonly parties = inject(PartiesService);
  private readonly bills = inject(BillsService);

  readonly isOpen = signal(false);
  readonly query = signal('');
  readonly remote = signal<TenantSearchItem[]>([]);
  readonly searching = signal(false);
  /** Names of the lookups that failed for the current query. */
  readonly failed = signal(false);

  private timer: ReturnType<typeof setTimeout> | undefined;
  private token = 0;

  /** Pages and actions this person can use, before any typing. */
  readonly local = computed<TenantSearchItem[]>(() => {
    const pages: TenantSearchItem[] = availableNav(permission => this.auth.can(permission)).map(item => ({
      id: `page:${item.id}`, kind: 'page', label: item.label, detail: item.description, keywords: '', icon: item.icon,
      url: this.tenants.link(item.path)
    }));
    const actions: TenantSearchItem[] = [
      {
        id: 'action:theme', kind: 'action', label: this.theme.dark() ? 'Switch to light mode' : 'Switch to dark mode',
        detail: 'Change how the app looks', keywords: 'theme dark light appearance', icon: this.theme.dark() ? 'sun' : 'moon',
        url: '', run: () => this.theme.toggle()
      }
    ];
    if (this.location.hasChoice() && !this.location.lockReason()) {
      for (const place of this.location.locations()) {
        if (place.id !== this.location.selectedId()) {
          actions.unshift({
            id: `action:location:${place.id}`, kind: 'action', label: `Bill from ${place.name}`,
            detail: 'Switch the location you are working at', keywords: 'location switch store warehouse change',
            icon: 'map-marker', url: '', run: () => this.location.select(place.id)
          });
        }
      }
    }
    return [...pages, ...actions];
  });

  /** Local matches first, then what the database found. */
  readonly results = computed<TenantSearchItem[]>(() => [...searchLocal(this.local(), this.query()), ...this.remote()]);

  open(): void {
    this.query.set('');
    this.remote.set([]);
    this.failed.set(false);
    this.isOpen.set(true);
  }

  close(): void {
    clearTimeout(this.timer);
    this.token++;
    this.searching.set(false);
    this.isOpen.set(false);
  }

  /** Remembers the text and, after a short pause, looks it up. */
  setQuery(value: string): void {
    this.query.set(value);
    clearTimeout(this.timer);
    const term = value.trim();
    if (term.length < MIN_REMOTE) {
      this.token++;
      this.remote.set([]);
      this.searching.set(false);
      this.failed.set(false);
      return;
    }
    this.searching.set(true);
    this.timer = setTimeout(() => void this.lookup(term), DEBOUNCE_MS);
  }

  /** Reads products, contacts and bills that match, for the lookups the person may use. */
  async lookup(term: string): Promise<void> {
    const token = ++this.token;
    const can = (permission: string) => this.auth.can(permission);
    let anyFailed = false;
    const guard = async (work: () => Promise<TenantSearchItem[]>): Promise<TenantSearchItem[]> => {
      try {
        return await work();
      } catch (error) {
        console.error('Search lookup failed.', error);
        anyFailed = true;
        return [];
      }
    };
    const [products, contacts, bills] = await Promise.all([
      can('products.view') || can('products.manage') ? guard(() => this.findProducts(term)) : Promise.resolve([]),
      can('parties.manage') ? guard(() => this.findContacts(term)) : Promise.resolve([]),
      can('bills.view') || can('bills.create') || can('bills.void') ? guard(() => this.findBills(term)) : Promise.resolve([])
    ]);
    if (token !== this.token) {
      return;
    }
    this.remote.set([...products, ...contacts, ...bills]);
    this.failed.set(anyFailed);
    this.searching.set(false);
  }

  private async findProducts(term: string): Promise<TenantSearchItem[]> {
    const page = await this.products.list(term, REMOTE_LIMIT, 0);
    return page.rows.map(row => {
      const name = row.variantName ? `${row.productName} ${row.variantName}` : row.productName;
      return {
        id: `product:${row.id}`, kind: 'product' as const, label: name,
        detail: [row.code, `${formatMoney(row.sellingPrice)} per ${row.unitSymbol}`].filter(Boolean).join(' · '),
        keywords: '', icon: 'box', url: this.tenants.link('/home/products'), queryParams: { q: row.code || row.productName }
      };
    });
  }

  private async findContacts(term: string): Promise<TenantSearchItem[]> {
    const page = await this.parties.list({ search: term, kind: 'all', includeInactive: false, limit: REMOTE_LIMIT, offset: 0 });
    return page.rows.map(row => ({
      id: `contact:${row.id}`, kind: 'contact' as const, label: row.name,
      detail: [row.phone, row.city].filter(Boolean).join(' · '), keywords: '', icon: 'address-book',
      url: this.tenants.link('/home/parties'), queryParams: { q: row.name }
    }));
  }

  private async findBills(term: string): Promise<TenantSearchItem[]> {
    const page = await this.bills.list({ search: term, status: 'all', from: null, to: null, limit: REMOTE_LIMIT, offset: 0 });
    return page.rows.map(row => ({
      id: `bill:${row.id}`, kind: 'bill' as const, label: row.number,
      detail: [row.partyName ?? 'Walk-in', formatMoney(row.grandTotal), row.status === 'voided' ? 'Void' : ''].filter(Boolean).join(' · '),
      keywords: '', icon: 'receipt', url: this.tenants.link(`/home/bills/${row.id}`)
    }));
  }
}
