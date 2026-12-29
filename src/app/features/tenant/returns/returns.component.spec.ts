import { TestBed } from '@angular/core/testing';
import { TenantService } from '../../../core/tenant/tenant.service';
import { ReturnsComponent } from './returns.component';
import { CreditNotePage, ReturnsService } from './returns.service';
describe('ReturnsComponent', () => {
  let returns: jasmine.SpyObj<ReturnsService>;
  const page: CreditNotePage = {
    rows: [{ id: 'n1', number: 'CMS/2026-27/00001', createdAt: '2027-01-02T09:00:00Z', billId: 'b1', billNumber: 'MS/2026-27/00001', locationName: 'Main store', partyName: null, grandTotal: 63.72, refundAmount: 0 }],
    total: 40, rangeTotal: 900, rangeRefund: 300
  };
  function create(): ReturnsComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: ReturnsService, useValue: returns },
        { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } }
      ]
    });
    return TestBed.runInInjectionContext(() => new ReturnsComponent());
  }
  beforeEach(() => {
    returns = jasmine.createSpyObj<ReturnsService>('ReturnsService', ['list']);
    returns.list.and.resolveTo(page);
  });
  it('loads the first page with its totals', async () => {
    const component = create();
    await component.load();
    expect(returns.list).toHaveBeenCalledWith({ search: '', from: null, to: null, limit: 25, offset: 0 });
    expect(component.rows.length).toBe(1);
    expect(component.total).toBe(40);
    expect(component.rangeRefund).toBe(300);
    expect(component.from1).toBe(1);
    expect(component.to1).toBe(25);
  });
  it('pages forward and back, and goes to the first page when a filter changes', async () => {
    const component = create();
    await component.load();
    component.page(1);
    expect(returns.list.calls.mostRecent().args[0].offset).toBe(25);
    component.page(-1);
    component.page(-1);
    expect(returns.list.calls.mostRecent().args[0].offset).toBe(0);
    component.page(1);
    component.search = ' ramesh ';
    component.applyFilters();
    expect(returns.list.calls.mostRecent().args[0]).toEqual({ search: 'ramesh', from: null, to: null, limit: 25, offset: 0 });
    expect(component.filtered).toBeTrue();
    component.clearFilters();
    expect(component.filtered).toBeFalse();
  });
  it('shows an error when loading fails', async () => {
    spyOn(console, 'error');
    returns.list.and.rejectWith(new Error('offline'));
    const component = create();
    await component.load();
    expect(component.loadError).toBe('Returns could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });
});
