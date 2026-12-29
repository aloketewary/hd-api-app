import { TestBed } from '@angular/core/testing';
import { InventoryService } from '../inventory/inventory.service';
import { AttentionService } from './attention.service';

describe('AttentionService', () => {
  let inventory: jasmine.SpyObj<InventoryService>;
  let service: AttentionService;

  beforeEach(() => {
    inventory = jasmine.createSpyObj<InventoryService>('InventoryService', ['summary']);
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
});
