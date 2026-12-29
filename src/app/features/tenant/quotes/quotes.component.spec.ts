import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { QuotePage, QuoteSummary, QuotesService } from './quotes.service';
import { QuotesComponent } from './quotes.component';

describe('QuotesComponent', () => {
  let quotes: jasmine.SpyObj<QuotesService>;
  const row = (over: Partial<QuoteSummary> = {}): QuoteSummary => ({
    id: 'q1', number: 'QMS/2026-27/00001', createdAt: '2027-01-02T09:00:00Z', status: 'pending', validUntil: '2027-01-09',
    locationName: 'Main store', partyName: 'Ramesh', itemCount: 2, grandTotal: 138.06, ...over
  });
  const page = (rows: QuoteSummary[], total = rows.length): QuotePage => ({ rows, total });

  function create(query: Record<string, string> = {}, permissions = ['quotes.create']) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: QuotesService, useValue: quotes },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (key: string) => query[key] ?? null } } } }
      ]
    });
    return TestBed.runInInjectionContext(() => new QuotesComponent());
  }

  beforeEach(() => {
    quotes = jasmine.createSpyObj<QuotesService>('QuotesService', ['list']);
    quotes.list.and.resolveTo(page([row()]));
  });

  it('loads the first page with no filters', async () => {
    const component = create();
    await component.load();
    expect(quotes.list).toHaveBeenCalledWith({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 });
    expect(component.rows.length).toBe(1);
    expect(component.from1).toBe(1);
    expect(component.canCreate).toBeTrue();
  });

  it('starts on the status the dashboard link asked for, and ignores one it does not know', async () => {
    const component = create({ status: 'approved' });
    component.ngOnInit();
    await Promise.resolve();
    expect(quotes.list.calls.mostRecent().args[0].status).toBe('approved');
    TestBed.resetTestingModule();
    const other = create({ status: 'nonsense' });
    other.ngOnInit();
    await Promise.resolve();
    expect(quotes.list.calls.mostRecent().args[0].status).toBe('all');
  });

  it('goes back to the first page when a filter changes, and pages forward', async () => {
    quotes.list.and.resolveTo(page([row()], 60));
    const component = create();
    await component.load();
    component.page(1);
    await Promise.resolve();
    expect(quotes.list.calls.mostRecent().args[0].offset).toBe(25);
    component.status = 'billed';
    component.applyFilters();
    await Promise.resolve();
    expect(quotes.list.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ status: 'billed', offset: 0 }));
    expect(component.filtered).toBeTrue();
  });

  it('clears every filter', async () => {
    const component = create();
    component.search = 'ram';
    component.status = 'expired';
    component.from = '2027-01-01';
    component.clearFilters();
    await Promise.resolve();
    expect(component.filtered).toBeFalse();
    expect(quotes.list.calls.mostRecent().args[0]).toEqual({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 });
  });

  it('names a status in words', () => {
    const component = create();
    expect(component.statusLabel('pending')).toBe('Waiting for approval');
    expect(component.statusLabel('expired')).toBe('Expired');
  });

  it('shows an error and stops loading when the list fails', async () => {
    spyOn(console, 'error');
    quotes.list.and.rejectWith(new Error('offline'));
    const component = create();
    await component.load();
    expect(component.loadError).toBe('Quotations could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });

  it('ignores a slow answer that arrives after a newer one', async () => {
    let finishSlow!: (value: QuotePage) => void;
    quotes.list.and.returnValues(new Promise<QuotePage>(resolve => (finishSlow = resolve)), Promise.resolve(page([row({ number: 'NEW' })])));
    const component = create();
    const slow = component.load();
    await component.load();
    finishSlow(page([row({ number: 'OLD' })]));
    await slow;
    expect(component.rows.map(item => item.number)).toEqual(['NEW']);
  });
});
