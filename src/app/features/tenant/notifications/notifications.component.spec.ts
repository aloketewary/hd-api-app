import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { InventoryService, StockRow } from '../inventory/inventory.service';
import { AttentionService } from '../shell/attention.service';
import { NotificationsComponent } from './notifications.component';
describe('NotificationsComponent', () => {
  let inventory: jasmine.SpyObj<InventoryService>;
  const row: StockRow = {
    variantId: 'v1', productName: 'Hex nut', localName: null, variantName: 'M8', code: null, unitSymbol: 'pc',
    locationId: 'l1', locationName: 'Main store', locationKind: 'store', quantity: 0, reorderLevel: 10, status: 'out'
  };
  function create(): NotificationsComponent {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: InventoryService, useValue: inventory },
        { provide: TenantService, useValue: { link: (path: string) => path } }
      ]
    });
    return TestBed.runInInjectionContext(() => new NotificationsComponent());
  }
  beforeEach(() => {
    inventory = jasmine.createSpyObj<InventoryService>('InventoryService', ['listStock', 'summary']);
    inventory.listStock.and.resolveTo({ rows: [row, { ...row, variantId: 'v2', status: 'ok', quantity: 50 }], total: 1 });
    inventory.summary.and.resolveTo({ outVariants: 1, lowVariants: 2, variants: 9, locations: 1 });
  });
  it('lists everything that needs attention first, and turns rows into notifications', async () => {
    const component = create();
    await component.load();
    expect(inventory.listStock).toHaveBeenCalledWith({ search: '', locationId: null, status: 'attention', limit: 25, offset: 0 });
    expect(component.notices.map(notice => notice.title)).toEqual(['Hex nut M8 is out of stock']);
    expect(component.total).toBe(1);
  });
  it('asks only for the chosen kind, starting again from the first page', async () => {
    const component = create();
    component.offset = 25;
    component.setFilter('low');
    await new Promise(resolve => setTimeout(resolve));
    expect(inventory.listStock).toHaveBeenCalledWith(jasmine.objectContaining({ status: 'low', offset: 0 }));
  });
  it('shows the counts on the chips from the same numbers as the bell', async () => {
    const component = create();
    expect(component.countFor('out')).toBeNull();
    await TestBed.inject(AttentionService).refresh();
    expect(component.countFor('out')).toBe(1);
    expect(component.countFor('low')).toBe(2);
    expect(component.countFor('attention')).toBe(3);
  });
  it('shows a sentence and keeps the page usable when loading fails', async () => {
    spyOn(console, 'error');
    inventory.listStock.and.rejectWith(new Error('offline'));
    const component = create();
    await component.load();
    expect(component.loadError).toBe('Notifications could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });
});
