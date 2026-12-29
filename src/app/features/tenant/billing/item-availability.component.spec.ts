import { TestBed } from '@angular/core/testing';
import { BillsService, ItemAvailability, SellableItem } from './bills.service';
import { ItemAvailabilityComponent } from './item-availability.component';

describe('ItemAvailabilityComponent', () => {
  let bills: jasmine.SpyObj<BillsService>;
  let component: ItemAvailabilityComponent;
  const gone: SellableItem = {
    variantId: 'v-gone', productName: 'Gone', localName: null, variantName: '', code: null, unitSymbol: 'pc',
    unitPrice: 5, listPrice: 5, onSale: false, taxRatePct: 0, available: 0, elsewhere: 14
  };
  const rows: ItemAvailability[] = [
    { locationId: 'l2', locationName: 'Depot', kind: 'warehouse', quantity: 12 },
    { locationId: 'l3', locationName: 'Market store', kind: 'store', quantity: 2 }
  ];
  beforeEach(() => {
    bills = jasmine.createSpyObj<BillsService>('BillsService', ['availability']);
    TestBed.configureTestingModule({ providers: [{ provide: BillsService, useValue: bills }] });
    component = TestBed.runInInjectionContext(() => new ItemAvailabilityComponent());
  });

  it('loads where the item is in stock', async () => {
    bills.availability.and.resolveTo(rows);
    await component.load(gone);
    expect(bills.availability).toHaveBeenCalledWith('v-gone');
    expect(component.item).toBe(gone);
    expect(component.rows).toEqual(rows);
    expect(component.error).toBeNull();
    expect(component.loading).toBeFalse();
  });

  it('says so when the stock cannot be loaded, and can try again', async () => {
    spyOn(console, 'error');
    bills.availability.and.rejectWith(new Error('network'));
    await component.load(gone);
    expect(component.rows).toEqual([]);
    expect(component.error).toBe('Stock at the other locations could not be loaded.');
    expect(component.loading).toBeFalse();
    bills.availability.and.resolveTo(rows);
    await component.load(gone);
    expect(component.error).toBeNull();
    expect(component.rows.length).toBe(2);
  });
});
