import { TestBed } from '@angular/core/testing';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { InventoryService, LocationRow } from '../inventory/inventory.service';
import { LocationsComponent } from './locations.component';
describe('LocationsComponent', () => {
  let inventory: jasmine.SpyObj<InventoryService>;
  let notifier: jasmine.SpyObj<Notifier>;
  const main: LocationRow = { id: 'l1', name: 'Main store', kind: 'store', address: 'Shop 4', city: 'Pune', isActive: true, billPrefix: 'MS' };
  const depot: LocationRow = { id: 'l2', name: 'Depot', kind: 'warehouse', address: '', city: '', isActive: true, billPrefix: null };
  async function render(permissions: string[] = ['locations.manage']) {
    TestBed.configureTestingModule({
      providers: [
        { provide: InventoryService, useValue: inventory },
        { provide: Notifier, useValue: notifier },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new LocationsComponent());
    await component.load();
    return { componentInstance: component };
  }
  beforeEach(() => {
    inventory = jasmine.createSpyObj<InventoryService>('InventoryService', ['listLocations', 'updateLocation', 'createLocation', 'setBillPrefix']);
    inventory.listLocations.and.resolveTo([main, depot]);
    inventory.updateLocation.and.resolveTo();
    inventory.setBillPrefix.and.resolveTo({ prefix: 'MAIN', startsNextYear: false });
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });
  it('loads the locations with their prefixes', async () => {
    const fixture = await render();
    expect(fixture.componentInstance.rows.map(row => row.billPrefix)).toEqual(['MS', null]);
  });
  it('leaves the prefix alone when it was not changed', async () => {
    const fixture = await render();
    const component = fixture.componentInstance;
    component.openEdit(main);
    await component.save();
    expect(inventory.updateLocation).toHaveBeenCalled();
    expect(inventory.setBillPrefix).not.toHaveBeenCalled();
    expect(notifier.info).toHaveBeenCalledWith('Main store was saved.');
  });
  it('sets a changed prefix in capitals and says when it starts', async () => {
    const fixture = await render();
    const component = fixture.componentInstance;
    component.openEdit(main);
    component.form.patchValue({ billPrefix: ' main' });
    expect(component.form.valid).toBeFalse();
    component.form.patchValue({ billPrefix: 'main' });
    await component.save();
    expect(inventory.setBillPrefix).toHaveBeenCalledWith('l1', 'MAIN');
    expect(notifier.info).toHaveBeenCalledWith('Main store was saved. New bills start with MAIN.');
    inventory.setBillPrefix.and.resolveTo({ prefix: 'MAIN', startsNextYear: true });
    component.openEdit(main);
    component.form.patchValue({ billPrefix: 'main' });
    await component.save();
    expect(notifier.info).toHaveBeenCalledWith('Main store was saved. Bills already numbered this year keep MS; MAIN starts with the next financial year.');
  });
  it('rejects a prefix that is too long or has symbols', async () => {
    const fixture = await render();
    const component = fixture.componentInstance;
    component.openEdit(main);
    component.form.patchValue({ billPrefix: 'TOOLONG' });
    await component.save();
    expect(inventory.updateLocation).not.toHaveBeenCalled();
    expect(component.fieldError('billPrefix')).toBe('Use 1 to 6 letters or digits, for example MS.');
    component.form.patchValue({ billPrefix: 'A-B' });
    expect(component.form.controls['billPrefix'].invalid).toBeTrue();
  });
  it('shows the database sentence when the prefix is taken, and keeps the dialog open', async () => {
    spyOn(console, 'error');
    inventory.setBillPrefix.and.rejectWith({ code: 'P0001', message: 'Another location already uses the prefix MS.' });
    const fixture = await render();
    const component = fixture.componentInstance;
    component.openEdit(depot);
    component.form.patchValue({ billPrefix: 'ms' });
    await component.save();
    expect(component.saveError).toBe('Another location already uses the prefix MS.');
    expect(component.dialogOpen).toBeTrue();
  });
  it('asks before deactivating, and does nothing when the answer is no', async () => {
    const fixture = await render();
    const ask = spyOn(TestBed.inject(ConfirmService), 'ask').and.returnValues(Promise.resolve(false), Promise.resolve(true));
    const component = fixture.componentInstance;
    const row = { ...main };
    await component.toggleActive(row);
    expect(inventory.updateLocation).not.toHaveBeenCalled();
    await component.toggleActive(row);
    expect(ask.calls.mostRecent().args[0].title).toBe('Deactivate this location?');
    expect(inventory.updateLocation).toHaveBeenCalled();
    expect(row.isActive).toBeFalse();
  });
});
