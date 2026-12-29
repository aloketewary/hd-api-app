import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/auth.service';
import { LocationContext } from '../../../../core/tenant/location-context.service';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { ThemeService } from '../../../../core/theme/theme.service';
import { BillsService } from '../../billing/bills.service';
import { PartiesService } from '../../parties/parties.service';
import { ProductsService } from '../../products/products.service';
import { TenantSearchService } from './tenant-search.service';
import { searchLocal } from './tenant-search';

describe('TenantSearchService', () => {
  let service: TenantSearchService;
  let products: jasmine.SpyObj<ProductsService>;
  let parties: jasmine.SpyObj<PartiesService>;
  let bills: jasmine.SpyObj<BillsService>;
  let theme: { dark: ReturnType<typeof signal<boolean>>; toggle: jasmine.Spy };
  let location: { hasChoice: () => boolean; lockReason: () => string | null; locations: () => unknown[]; selectedId: () => string; select: jasmine.Spy };

  function setup(permissions: string[], locationChoice = true) {
    products = jasmine.createSpyObj<ProductsService>('ProductsService', ['list']);
    products.list.and.resolveTo({
      total: 1,
      rows: [{ id: 'v1', productName: 'Hex bolt', variantName: 'M8', code: 'HB-8', unitSymbol: 'pc', sellingPrice: 55 }]
    } as any);
    parties = jasmine.createSpyObj<PartiesService>('PartiesService', ['list']);
    parties.list.and.resolveTo({ total: 1, rows: [{ id: 'p1', name: 'Ramesh Traders', phone: '98200', city: 'Pune' }] } as any);
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['list']);
    bills.list.and.resolveTo({ rows: [{ id: 'b1', number: 'MS/2026-27/00112', partyName: null, grandTotal: 2714, status: 'final' }], total: 1, rangeTotal: 0, rangeBalance: 0 } as any);
    theme = { dark: signal(false), toggle: jasmine.createSpy('toggle') };
    location = {
      hasChoice: () => locationChoice,
      lockReason: () => null,
      locations: () => [{ id: 'l1', name: 'Main store' }, { id: 'l2', name: 'Depot' }],
      selectedId: () => 'l1',
      select: jasmine.createSpy('select')
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } },
        { provide: ThemeService, useValue: theme },
        { provide: LocationContext, useValue: location },
        { provide: ProductsService, useValue: products },
        { provide: PartiesService, useValue: parties },
        { provide: BillsService, useValue: bills }
      ]
    });
    service = TestBed.inject(TenantSearchService);
  }

  it('lists only the pages the role may open, before anything is typed', () => {
    setup(['products.view']);
    const labels = service.results().map(item => item.label);
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('Products');
    expect(labels).not.toContain('Roles');
    expect(service.results().find(item => item.label === 'Products')?.url).toBe('/acme/home/products');
  });

  it('offers to switch location and dark mode as actions', () => {
    setup([]);
    service.setQuery('depot');
    const action = service.results().find(item => item.label === 'Bill from Depot');
    expect(action?.kind).toBe('action');
    action!.run!();
    expect(location.select).toHaveBeenCalledWith('l2');
    expect(service.results().some(item => item.label === 'Bill from Main store')).toBeFalse();
    service.setQuery('dark');
    service.results().find(item => item.id === 'action:theme')!.run!();
    expect(theme.toggle).toHaveBeenCalled();
  });

  it('does not offer a location switch to a person with one location', () => {
    setup([], false);
    service.setQuery('bill from');
    expect(service.results().length).toBe(0);
  });

  it('looks up products, contacts and bills, each only when the role may read it', async () => {
    setup(['products.view', 'parties.manage', 'bills.view']);
    await service.lookup('hex');
    expect(products.list).toHaveBeenCalledWith('hex', 5, 0);
    expect(parties.list).toHaveBeenCalled();
    expect(bills.list).toHaveBeenCalled();
    const kinds = service.remote().map(item => item.kind);
    expect(kinds).toEqual(['product', 'contact', 'bill']);
    expect(service.remote()[0].queryParams).toEqual({ q: 'HB-8' });
    expect(service.remote()[2].url).toBe('/acme/home/bills/b1');
  });

  it('skips lookups the role may not use', async () => {
    setup(['bills.view']);
    await service.lookup('x1');
    expect(products.list).not.toHaveBeenCalled();
    expect(parties.list).not.toHaveBeenCalled();
    expect(bills.list).toHaveBeenCalled();
  });

  it('keeps pages and the other lookups when one lookup fails, and says so', async () => {
    spyOn(console, 'error');
    setup(['products.view', 'bills.view']);
    products.list.and.rejectWith(new Error('offline'));
    await service.lookup('hex');
    expect(service.failed()).toBeTrue();
    expect(service.remote().map(item => item.kind)).toEqual(['bill']);
  });

  it('waits for two letters and a pause before it asks the database', async () => {
    setup(['products.view']);
    service.setQuery('h');
    expect(products.list).not.toHaveBeenCalled();
    service.setQuery('he');
    expect(service.searching()).toBeTrue();
    expect(products.list).not.toHaveBeenCalled();
    await new Promise(resolve => setTimeout(resolve, 320));
    expect(products.list).toHaveBeenCalledTimes(1);
    expect(service.searching()).toBeFalse();
  });

  it('drops the answer of an earlier query that finishes late', async () => {
    setup(['products.view']);
    let release!: (value: unknown) => void;
    products.list.and.returnValues(new Promise(resolve => (release = resolve)) as any, Promise.resolve({ total: 0, rows: [] }) as any);
    const first = service.lookup('hex');
    await service.lookup('nut');
    release({ total: 1, rows: [{ id: 'v1', productName: 'Hex', variantName: '', code: '', unitSymbol: 'pc', sellingPrice: 1 }] });
    await first;
    expect(service.remote()).toEqual([]);
  });

  it('clears everything when opened again', () => {
    setup(['products.view']);
    service.setQuery('bolt');
    service.open();
    expect(service.query()).toBe('');
    expect(service.remote()).toEqual([]);
    expect(service.isOpen()).toBeTrue();
    service.close();
    expect(service.isOpen()).toBeFalse();
  });
});

describe('searchLocal', () => {
  const item = (id: string, label: string, detail = '') => ({ id, kind: 'page' as const, label, detail, keywords: '', icon: 'x', url: '/' + id });
  const items = [item('a', 'Stock', 'Count and move'), item('b', 'New bill', 'Sell at the counter'), item('c', 'Bills', 'Past bills')];

  it('returns everything in order for an empty query', () => {
    expect(searchLocal(items, '').map(entry => entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('ranks a label that starts with the word first, then a word inside, then the detail', () => {
    expect(searchLocal(items, 'bill').map(entry => entry.id)).toEqual(['c', 'b']);
    expect(searchLocal(items, 'count').map(entry => entry.id)).toEqual(['a', 'b']);
  });

  it('needs every word to match', () => {
    expect(searchLocal(items, 'new stock')).toEqual([]);
  });
});
