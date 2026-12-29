import { TestBed } from '@angular/core/testing';
import { LocationContext } from '../../../../core/tenant/location-context.service';
import { SupabaseService } from '../../../../core/supabase.service';
import { LocationSwitcherComponent } from './location-switcher.component';

describe('LocationSwitcherComponent', () => {
  let supabase: jasmine.SpyObj<SupabaseService>;
  const rows = [{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }];

  async function render(data: unknown[]) {
    localStorage.removeItem('hd.bill-location');
    supabase = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    supabase.rpc.and.resolveTo({ data, error: null } as any);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: supabase }] });
    await TestBed.inject(LocationContext).load();
    const fixture = TestBed.createComponent(LocationSwitcherComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('shows a dropdown with an accessible name when the person has several locations', async () => {
    const fixture = await render(rows);
    const select = fixture.nativeElement.querySelector('p-select') as HTMLElement;
    expect(select).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Main store');
    expect(fixture.nativeElement.querySelector('[aria-label="Billing location"]')).not.toBeNull();
  });

  it('shows the name as plain text for a person with one location', async () => {
    const fixture = await render([rows[0]]);
    expect(fixture.nativeElement.querySelector('p-select')).toBeNull();
    expect(fixture.nativeElement.querySelector('.loc-fixed')?.textContent).toContain('Main store');
  });

  it('shows nothing for a person with no location', async () => {
    const fixture = await render([]);
    expect((fixture.nativeElement as HTMLElement).textContent?.trim()).toBe('');
  });

  it('puts the reason in the name of the dropdown while it is locked', async () => {
    const fixture = await render(rows);
    TestBed.inject(LocationContext).lock('Clear the bill to change the location.');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-label="Billing location. Clear the bill to change the location."]')).not.toBeNull();
  });
});
