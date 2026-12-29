import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TenantSearchComponent } from './tenant-search.component';
import { TenantSearchService } from './tenant-search.service';
import { TenantSearchItem } from './tenant-search';

describe('TenantSearchComponent', () => {
  const page = (id: string, label: string): TenantSearchItem => ({ id, kind: 'page', label, detail: '', keywords: '', icon: 'box', url: '/acme/home/' + id });
  let router: jasmine.SpyObj<Router>;
  let component: TenantSearchComponent;
  let service: { results: ReturnType<typeof signal<TenantSearchItem[]>>; query: ReturnType<typeof signal<string>>; searching: () => boolean; failed: () => boolean; isOpen: () => boolean; open: jasmine.Spy; close: jasmine.Spy; setQuery: jasmine.Spy };

  beforeEach(() => {
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    router.navigate.and.resolveTo(true);
    service = {
      results: signal([page('stock', 'Stock'), page('bills', 'Bills'), page('units', 'Units')]),
      query: signal(''),
      searching: () => false,
      failed: () => false,
      isOpen: () => true,
      open: jasmine.createSpy('open'),
      close: jasmine.createSpy('close'),
      setQuery: jasmine.createSpy('setQuery')
    };
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: router }, { provide: TenantSearchService, useValue: service }] });
    component = TestBed.runInInjectionContext(() => new TenantSearchComponent());
  });

  const key = (name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, cancelable: true });
    component.onKeydown(event);
    return event;
  };

  it('moves the highlight with the arrow keys and wraps around', () => {
    expect(component.active()).toBe(0);
    key('ArrowDown');
    expect(component.active()).toBe(1);
    key('ArrowDown');
    key('ArrowDown');
    expect(component.active()).toBe(0);
    key('ArrowUp');
    expect(component.active()).toBe(2);
  });

  it('opens the highlighted result with Enter and closes the palette', async () => {
    key('ArrowDown');
    key('Enter');
    await Promise.resolve();
    expect(service.close).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/acme/home/bills'], { queryParams: {} });
  });

  it('runs an action instead of navigating', async () => {
    const run = jasmine.createSpy('run');
    await component.choose({ ...page('theme', 'Dark mode'), kind: 'action', url: '', run });
    expect(run).toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('passes the query a product or contact result carries', async () => {
    await component.choose({ ...page('product:1', 'Hex bolt'), kind: 'product', queryParams: { q: 'HB-8' } });
    expect(router.navigate).toHaveBeenCalledWith(['/acme/home/product:1'], { queryParams: { q: 'HB-8' } });
  });

  it('sends typing to the service and puts the highlight back on the first result', () => {
    key('ArrowDown');
    component.onQuery('bo');
    expect(service.setQuery).toHaveBeenCalledWith('bo');
    expect(component.active()).toBe(0);
  });

  it('says what happened when nothing matches', () => {
    service.results.set([]);
    service.query.set('zzz');
    expect(component.status()).toBe('Nothing matches "zzz".');
  });
});
