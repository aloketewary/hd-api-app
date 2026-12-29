import { TestBed } from '@angular/core/testing';
import { InventoryService } from '../inventory/inventory.service';
import { AttentionService } from './attention.service';

describe('AttentionService', () => {
  let inventory: jasmine.SpyObj<InventoryService>;
  let service: AttentionService;

  beforeEach(() => {
    inventory = jasmine.createSpyObj<InventoryService>('InventoryService', ['summary', 'listStock']);
    inventory.listStock.and.resolveTo({ rows: [], total: 0 });
    TestBed.configureTestingModule({ providers: [{ provide: InventoryService, useValue: inventory }] });
    service = TestBed.inject(AttentionService);
  });

  it('adds out and low counts', async () => {
    inventory.summary.and.resolveTo({ outVariants: 2, lowVariants: 5, variants: 9, locations: 1 });
    await service.refresh();
    expect(service.counts()).toEqual({ out: 2, low: 5 });
    expect(service.total()).toBe(7);
  });

  it('keeps the last numbers when a refresh fails, and clears them on reset', async () => {
    spyOn(console, 'error');
    inventory.summary.and.resolveTo({ outVariants: 1, lowVariants: 0, variants: 9, locations: 1 });
    await service.refresh();
    inventory.summary.and.rejectWith(new Error('offline'));
    await service.refresh();
    expect(service.total()).toBe(1);
    service.reset();
    expect(service.counts()).toBeNull();
    expect(service.total()).toBe(0);
  });
  it('reads the first three rows that need attention', async () => {
    const row = { variantId: 'v1', productName: 'Nut', localName: null, variantName: '', code: null, unitSymbol: 'pc', locationId: 'l1',
      locationName: 'Main store', locationKind: 'store' as const, quantity: 0, reorderLevel: 10, status: 'out' as const };
    inventory.summary.and.resolveTo({ outVariants: 1, lowVariants: 0, variants: 9, locations: 1 });
    inventory.listStock.and.resolveTo({ rows: [row], total: 1 });
    await service.refresh();
    expect(inventory.listStock).toHaveBeenCalledWith({ search: '', locationId: null, status: 'attention', limit: 3, offset: 0 });
    expect(service.latest()).toEqual([row]);
    service.reset();
    expect(service.latest()).toEqual([]);
  });
  it('keeps the counts when only the rows fail to load', async () => {
    spyOn(console, 'error');
    inventory.summary.and.resolveTo({ outVariants: 2, lowVariants: 1, variants: 9, locations: 1 });
    inventory.listStock.and.rejectWith(new Error('offline'));
    await service.refresh();
    expect(service.total()).toBe(3);
    expect(service.latest()).toEqual([]);
  });
});
