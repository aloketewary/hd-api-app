import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { InventoryService, LocationRow, StockPage, StockRow, StockSummary } from '../inventory/inventory.service';
import { StockComponent } from './stock.component';

describe('StockComponent', () => {
  let inventorySpy: jasmine.SpyObj<InventoryService>;
  let notifierSpy: jasmine.SpyObj<Notifier>;

  const store: LocationRow = { id: 'l-store', name: 'Main store', kind: 'store', address: '', city: '', isActive: true, billPrefix: null };
  const warehouse: LocationRow = { id: 'l-wh', name: 'Warehouse', kind: 'warehouse', address: '', city: '', isActive: true, billPrefix: null };
  const bolt: StockRow = {
    variantId: 'v1', productName: 'Hex bolt', localName: null, variantName: 'M8', code: 'HB-8', unitSymbol: 'pc',
    locationId: 'l-store', locationName: 'Main store', locationKind: 'store', quantity: 4, reorderLevel: 10, status: 'low'
  };
  const page: StockPage = { rows: [bolt], total: 1 };
  const summary: StockSummary = { outVariants: 0, lowVariants: 1, variants: 3, locations: 2 };

  function create(permissions: string[], query: Record<string, string> = {}): StockComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: InventoryService, useValue: inventorySpy },
        { provide: Notifier, useValue: notifierSpy },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }
      ]
    });
    return TestBed.runInInjectionContext(() => new StockComponent());
  }

  beforeEach(() => {
    inventorySpy = jasmine.createSpyObj<InventoryService>('InventoryService',
      ['listStock', 'summary', 'listLocations', 'setStock', 'transferStock', 'receiveStock', 'recentReceipts', 'costContext']);
    inventorySpy.listStock.and.resolveTo({ ...page, rows: [{ ...bolt }] });
    inventorySpy.summary.and.resolveTo({ ...summary });
    inventorySpy.listLocations.and.resolveTo([store, warehouse]);
    inventorySpy.setStock.and.resolveTo();
    inventorySpy.transferStock.and.resolveTo();
    inventorySpy.receiveStock.and.resolveTo({ quantity: 54, buyPrice: 45 });
    inventorySpy.recentReceipts.and.resolveTo([]);
    inventorySpy.costContext.and.resolveTo({ onHand: 50, buyPrice: 40 });
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });

  it('starts on the status named in the address, and passes it to the list', async () => {
    const component = create(['stock.view'], { status: 'out' });
    component.ngOnInit();
    await component.load();
    expect(component.status).toBe('out');
    expect(inventorySpy.listStock).toHaveBeenCalledWith(jasmine.objectContaining({ status: 'out', locationId: null, offset: 0 }));
  });

  it('loads the list, the counts and the locations', async () => {
    const component = create(['stock.view']);
    component.ngOnInit();
    await new Promise(resolve => setTimeout(resolve));
    expect(component.rows.length).toBe(1);
    expect(component.summary?.lowVariants).toBe(1);
    expect(component.locationOptions.map(option => option.name)).toEqual(['All locations', 'Main store', 'Warehouse']);
  });

  it('lets only stock managers count and move', () => {
    expect(create(['stock.view']).canManage).toBeFalse();
    TestBed.resetTestingModule();
    expect(create(['stock.view', 'stock.manage']).canManage).toBeTrue();
  });

  it('shows the count and asks for a reason when the quantity is blank', async () => {
    const component = create(['stock.manage']);
    component.openCount({ ...bolt });
    component.countForm.controls['quantity'].setValue('');
    await component.saveCount();
    expect(inventorySpy.setStock).not.toHaveBeenCalled();
    expect(component.countSubmitted).toBeTrue();
    expect(component.countQuantityError()).toBe('Enter the counted quantity.');
  });

  it('saves a count at the row location and refreshes the list', async () => {
    const component = create(['stock.manage']);
    component.openCount({ ...bolt });
    component.countForm.controls['quantity'].setValue(7);
    component.countForm.controls['reorderLevel'].setValue(10);
    await component.saveCount();
    expect(inventorySpy.setStock).toHaveBeenCalledWith('v1', 'l-store', 7, 10, '');
    expect(component.countOpen).toBeFalse();
    expect(notifierSpy.info).toHaveBeenCalled();
    expect(inventorySpy.listStock).toHaveBeenCalled();
  });

  it('turns the total paid for a lot into a price per unit and previews the new average', async () => {
    const component = create(['stock.manage', 'products.cost.view']);
    await component.openReceive({ ...bolt });
    component.receiveForm.patchValue({ quantity: 50, cost: 2500 });
    expect(component.receiveUnitCost).toBe(50);
    expect(component.receiveAverage).toBe(45);
    component.setReceiveBasis('unit');
    component.receiveForm.patchValue({ cost: 55 });
    expect(component.receiveUnitCost).toBe(55);
    expect(component.receiveAverage).toBe(47.5);
  });
  it('receives a lot at the row location with the cost of one unit, then refreshes', async () => {
    const component = create(['stock.manage', 'products.cost.view', 'products.manage']);
    await component.openReceive({ ...bolt });
    component.receiveForm.patchValue({ quantity: 50, cost: 2500, sellingPrice: 65, note: 'Lot 2' });
    await component.saveReceive();
    expect(inventorySpy.receiveStock).toHaveBeenCalledWith({
      variantId: 'v1', locationId: 'l-store', quantity: 50, unitCost: 50, sellingPrice: 65, note: 'Lot 2'
    });
    expect(component.receiveOpen).toBeFalse();
    expect(inventorySpy.listStock).toHaveBeenCalled();
  });
  it('sends no cost or price from a person who may not see cost or change prices', async () => {
    const component = create(['stock.manage']);
    await component.openReceive({ ...bolt });
    component.receiveForm.patchValue({ quantity: 5, cost: 100, sellingPrice: 9 });
    await component.saveReceive();
    expect(inventorySpy.receiveStock).toHaveBeenCalledWith(jasmine.objectContaining({ unitCost: null, sellingPrice: null }));
    expect(inventorySpy.costContext).toHaveBeenCalledWith('v1', false);
  });
  it('asks for a quantity before receiving, and keeps the dialog open with the database sentence on failure', async () => {
    const component = create(['stock.manage']);
    await component.openReceive({ ...bolt });
    await component.saveReceive();
    expect(inventorySpy.receiveStock).not.toHaveBeenCalled();
    expect(component.receiveQuantityMessage()).toBe('Enter the quantity that arrived.');
    inventorySpy.receiveStock.and.rejectWith({ code: 'P0001', message: 'You do not have access to that location.' });
    component.receiveForm.patchValue({ quantity: 5 });
    await component.saveReceive();
    expect(component.receiveOpen).toBeTrue();
    expect(component.receiveFailure).toBe('You do not have access to that location.');
  });
  it('keeps the move dialog open and shows the database sentence when a move fails', async () => {
    inventorySpy.transferStock.and.rejectWith({ code: 'P0001', message: 'Not enough stock at the source. It holds 4.' });
    const component = create(['stock.manage']);
    component.openMove({ ...bolt });
    component.moveForm.controls['toLocationId'].setValue('l-wh');
    component.moveForm.controls['quantity'].setValue(2);
    await component.saveMove();
    expect(component.moveOpen).toBeTrue();
    expect(component.moveFailure).toBe('Not enough stock at the source. It holds 4.');
  });

  it('refuses to move more than the source holds, without calling the database', async () => {
    const component = create(['stock.manage']);
    component.openMove({ ...bolt });
    component.moveForm.controls['toLocationId'].setValue('l-wh');
    component.moveForm.controls['quantity'].setValue(9);
    await component.saveMove();
    expect(inventorySpy.transferStock).not.toHaveBeenCalled();
    expect(component.moveQuantityError()).toBe('Only 4 pc here.');
  });

  it('offers only the other active locations as move targets', () => {
    const component = create(['stock.manage']);
    component.locations = [store, warehouse, { ...store, id: 'l-old', name: 'Closed', isActive: false }];
    component.openMove({ ...bolt });
    expect(component.moveTargets.map(location => location.id)).toEqual(['l-wh']);
  });
});
