import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { BillPage, BillSummary, BillsService } from './bills.service';
import { BillsComponent } from './bills.component';

describe('BillsComponent', () => {
  let bills: jasmine.SpyObj<BillsService>;
  let component: BillsComponent;
  const row = (over: Partial<BillSummary> = {}): BillSummary => ({
    id: 'b1', number: 'MS/2026-27/00001', createdAt: '2027-01-02T09:00:00Z', status: 'final', locationName: 'Main store',
    partyName: null, itemCount: 2, grandTotal: 120, paidTotal: 120, balance: 0, ...over
  });
  const page = (rows: BillSummary[], total = rows.length): BillPage => ({ rows, total, rangeTotal: 500, rangeBalance: 20 });

  beforeEach(() => {
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['list']);
    bills.list.and.resolveTo(page([row()]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BillsService, useValue: bills },
        { provide: AuthService, useValue: { can: (permission: string) => permission === 'bills.create' } },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } }
      ]
    });
    component = TestBed.runInInjectionContext(() => new BillsComponent());
  });

  it('loads the first page with no filters and keeps the totals of the range', async () => {
    await component.load();
    expect(bills.list).toHaveBeenCalledWith({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 });
    expect(component.rangeTotal).toBe(500);
    expect(component.rangeBalance).toBe(20);
    expect(component.from1).toBe(1);
    expect(component.to1).toBe(1);
    expect(component.canCreate).toBeTrue();
  });

  it('goes back to the first page when a filter changes, and pages forward', async () => {
    bills.list.and.resolveTo(page([row()], 60));
    await component.load();
    component.page(1);
    await Promise.resolve();
    expect(bills.list.calls.mostRecent().args[0].offset).toBe(25);
    component.setStatus('voided');
    await Promise.resolve();
    expect(bills.list.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ status: 'voided', offset: 0 }));
    expect(component.filtered).toBeTrue();
  });

  it('filters to today', async () => {
    component.today();
    await Promise.resolve();
    const args = bills.list.calls.mostRecent().args[0];
    expect(args.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(args.to).toBe(args.from);
  });

  it('clears every filter', async () => {
    component.search = 'ram';
    component.status = 'final';
    component.from = '2027-01-01';
    component.clearFilters();
    await Promise.resolve();
    expect(component.filtered).toBeFalse();
    expect(bills.list.calls.mostRecent().args[0]).toEqual({ search: '', status: 'all', from: null, to: null, limit: 25, offset: 0 });
  });

  it('shows an error and stops loading when the list fails', async () => {
    spyOn(console, 'error');
    bills.list.and.rejectWith(new Error('offline'));
    await component.load();
    expect(component.loadError).toBe('Bills could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });

  it('ignores a slow answer that arrives after a newer one', async () => {
    let finishSlow!: (value: BillPage) => void;
    bills.list.and.returnValues(new Promise<BillPage>(resolve => (finishSlow = resolve)), Promise.resolve(page([row({ id: 'new', number: 'NEW' })])));
    const slow = component.load();
    await component.load();
    finishSlow(page([row({ id: 'old', number: 'OLD' })]));
    await slow;
    expect(component.rows.map(item => item.number)).toEqual(['NEW']);
  });
});
