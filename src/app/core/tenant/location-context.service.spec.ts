import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../supabase.service';
import { LOCATION_KEY, LocationContext } from './location-context.service';

describe('LocationContext', () => {
  let supabase: jasmine.SpyObj<SupabaseService>;
  let context: LocationContext;
  const rows = [{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }];

  beforeEach(() => {
    localStorage.removeItem(LOCATION_KEY);
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    supabase.rpc.and.resolveTo({ data: rows, error: null } as any);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    context = TestBed.inject(LocationContext);
  });

  it('lists the locations a person may use and starts at the first', async () => {
    await context.load();
    expect(supabase.rpc).toHaveBeenCalledWith('list_my_locations');
    expect(context.locations()).toEqual([{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }]);
    expect(context.selectedId()).toBe('l1');
    expect(context.hasChoice()).toBeTrue();
  });

  it('reads the locations once, unless asked to read them again', async () => {
    await context.load();
    await context.load();
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    await context.load(true);
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
  });

  it('offers no choice to a person with one location', async () => {
    supabase.rpc.and.resolveTo({ data: [rows[0]], error: null } as any);
    await context.load();
    expect(context.hasChoice()).toBeFalse();
    expect(context.selected()?.name).toBe('Main store');
  });

  it('remembers the pick and comes back to it, and ignores a saved location the person no longer has', async () => {
    await context.load();
    context.select('l2');
    expect(localStorage.getItem(LOCATION_KEY)).toBe('l2');
    await context.load(true);
    expect(context.selectedId()).toBe('l2');
    localStorage.setItem(LOCATION_KEY, 'gone');
    await context.load(true);
    expect(context.selectedId()).toBe('l1');
  });

  it('ignores an unknown location and every change while it is locked', async () => {
    await context.load();
    context.select('nope');
    expect(context.selectedId()).toBe('l1');
    context.lock('Clear the bill to change the location.');
    context.select('l2');
    expect(context.selectedId()).toBe('l1');
    context.lock(null);
    context.select('l2');
    expect(context.selectedId()).toBe('l2');
  });

  it('flags a failure so the page can offer to try again, and recovers on the next load', async () => {
    spyOn(console, 'error');
    supabase.rpc.and.resolveTo({ data: null, error: new Error('offline') } as any);
    await context.load();
    expect(context.failed()).toBeTrue();
    expect(context.loaded()).toBeFalse();
    supabase.rpc.and.resolveTo({ data: rows, error: null } as any);
    await context.load();
    expect(context.failed()).toBeFalse();
    expect(context.loaded()).toBeTrue();
  });

  it('forgets everything at sign-out', async () => {
    await context.load();
    context.lock('x');
    context.reset();
    expect(context.locations()).toEqual([]);
    expect(context.selectedId()).toBe('');
    expect(context.lockReason()).toBeNull();
    await context.load();
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
  });
});
