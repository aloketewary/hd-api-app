import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { CreditPage, CreditParty, KhataService } from './khata.service';
import { CreditComponent } from './credit.component';

describe('CreditComponent', () => {
  let khata: jasmine.SpyObj<KhataService>;
  let component: CreditComponent;
  const row = (over: Partial<CreditParty> = {}): CreditParty => ({
    partyId: 'p1', name: 'Ramesh', phone: '98200', city: 'Pune', owed: 600, openBills: 3, oldestAt: null, hasOpening: false, ...over
  });
  const page = (rows: CreditParty[], total = rows.length): CreditPage => ({ rows, total, totalOwed: 700 });

  beforeEach(() => {
    khata = jasmine.createSpyObj<KhataService>('KhataService', ['listCreditParties']);
    khata.listCreditParties.and.resolveTo(page([row()]));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: KhataService, useValue: khata }, { provide: TenantService, useValue: { link: (path: string) => `/acme${path}` } }]
    });
    component = TestBed.runInInjectionContext(() => new CreditComponent());
  });

  it('loads the first page and the total owed', async () => {
    await component.load();
    expect(khata.listCreditParties).toHaveBeenCalledWith('', 25, 0);
    expect(component.totalOwed).toBe(700);
    expect(component.from).toBe(1);
    expect(component.to).toBe(1);
  });

  it('describes how long credit has waited and marks old credit', () => {
    const now = Date.now();
    const daysAgo = (days: number) => new Date(now - days * 86_400_000 - 60_000).toISOString();
    expect(component.age(row({ oldestAt: null }))).toBe('-');
    expect(component.age(row({ oldestAt: new Date(now).toISOString() }))).toBe('Today');
    expect(component.age(row({ oldestAt: daysAgo(1) }))).toBe('1 day');
    expect(component.age(row({ oldestAt: daysAgo(12) }))).toBe('12 days');
    expect(component.isOld(row({ oldestAt: daysAgo(12) }))).toBeFalse();
    expect(component.isOld(row({ oldestAt: daysAgo(31) }))).toBeTrue();
    expect(component.isOld(row({ oldestAt: null }))).toBeFalse();
  });

  it('searches from the first page and pages forward', async () => {
    khata.listCreditParties.and.resolveTo(page([row()], 60));
    await component.load();
    component.page(1);
    await Promise.resolve();
    expect(khata.listCreditParties.calls.mostRecent().args).toEqual(['', 25, 25]);
    component.onSearch('ram');
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(khata.listCreditParties.calls.mostRecent().args).toEqual(['ram', 25, 0]);
  });

  it('shows an error and stops loading when it fails', async () => {
    spyOn(console, 'error');
    khata.listCreditParties.and.rejectWith(new Error('offline'));
    await component.load();
    expect(component.loadError).toBe('Credit could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });

  it('ignores a slow answer that arrives after a newer one', async () => {
    let finishSlow!: (value: CreditPage) => void;
    khata.listCreditParties.and.returnValues(new Promise<CreditPage>(resolve => (finishSlow = resolve)), Promise.resolve(page([row({ name: 'NEW' })])));
    const slow = component.load();
    await component.load();
    finishSlow(page([row({ name: 'OLD' })]));
    await slow;
    expect(component.rows.map(item => item.name)).toEqual(['NEW']);
  });
});
