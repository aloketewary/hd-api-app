import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../../core/notifier.service';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { BillFormatsService } from '../../billing/bill-formats.service';
import { BillFormatsSettingsComponent } from './bill-formats-settings.component';
describe('BillFormatsSettingsComponent', () => {
  let service: jasmine.SpyObj<BillFormatsService>;
  let notifier: jasmine.SpyObj<Notifier>;
  function create(): BillFormatsSettingsComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: BillFormatsService, useValue: service },
        { provide: Notifier, useValue: notifier },
        { provide: TenantService, useValue: { current: () => ({ name: 'Acme', theme: { appName: '' }, preferences: {} }) } }
      ]
    });
    return TestBed.runInInjectionContext(() => new BillFormatsSettingsComponent());
  }
  beforeEach(() => {
    service = jasmine.createSpyObj<BillFormatsService>('BillFormatsService', ['list', 'save']);
    service.list.and.resolveTo([
      { id: 'l1', name: 'Main store', isActive: true, formatIds: ['thermal-80', 'a4-classic'], defaultId: 'thermal-80' },
      { id: 'l2', name: 'Closed', isActive: false, formatIds: ['a4-classic'], defaultId: 'a4-classic' }
    ]);
    service.save.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
  });
  it('lists the active locations with what each offers, in catalog order, and the stored default', async () => {
    const component = create();
    await component.load();
    expect(component.locations.length).toBe(1);
    expect(component.locations[0].enabled).toEqual(['a4-classic', 'thermal-80']);
    expect(component.locations[0].defaultId).toBe('thermal-80');
    expect(component.isDirty(component.locations[0])).toBeFalse();
  });
  it('turns formats on and off, never leaves a location with none, and moves the default off a format switched off', async () => {
    const component = create();
    await component.load();
    const choice = component.locations[0];
    const a4 = component.formats.find(format => format.id === 'a4-classic')!;
    const thermal = component.formats.find(format => format.id === 'thermal-80')!;
    const dot = component.formats.find(format => format.id === 'dot-matrix-full')!;
    component.toggle(choice, dot, true);
    expect(choice.enabled).toEqual(['a4-classic', 'thermal-80', 'dot-matrix-full']);
    component.toggle(choice, thermal, false);
    expect(choice.enabled).toEqual(['a4-classic', 'dot-matrix-full']);
    expect(choice.defaultId).toBe('a4-classic');
    component.toggle(choice, dot, false);
    expect(component.isLast(choice, a4)).toBeTrue();
    component.toggle(choice, a4, false);
    expect(choice.enabled).toEqual(['a4-classic']);
  });
  it('only lets a format that is offered become the default', async () => {
    const component = create();
    await component.load();
    const choice = component.locations[0];
    component.makeDefault(choice, component.formats.find(format => format.id === 'thermal-58')!);
    expect(choice.defaultId).toBe('thermal-80');
    component.makeDefault(choice, component.formats[0]);
    expect(choice.defaultId).toBe('a4-classic');
    expect(component.isDirty(choice)).toBeTrue();
  });
  it('saves one location, then is no longer changed', async () => {
    const component = create();
    await component.load();
    const choice = component.locations[0];
    component.makeDefault(choice, component.formats[0]);
    await component.save(choice);
    expect(service.save).toHaveBeenCalledWith('l1', ['a4-classic', 'thermal-80'], 'a4-classic');
    expect(notifier.info).toHaveBeenCalledWith('Bill formats for Main store were saved.');
    expect(component.isDirty(choice)).toBeFalse();
    await component.save(choice);
    expect(service.save).toHaveBeenCalledTimes(1);
  });
  it('shows the database sentence and keeps the change when saving fails', async () => {
    spyOn(console, 'error');
    service.save.and.rejectWith({ code: 'P0001', message: 'Choose at least one bill format.' });
    const component = create();
    await component.load();
    const choice = component.locations[0];
    component.makeDefault(choice, component.formats[0]);
    await component.save(choice);
    expect(choice.error).toBe('Choose at least one bill format.');
    expect(component.isDirty(choice)).toBeTrue();
    expect(choice.saving).toBeFalse();
  });
  it('opens a preview of a made-up bill in the chosen format', async () => {
    const component = create();
    await component.load();
    component.preview(component.locations[0], component.formats[2]);
    expect(component.previewOpen).toBeTrue();
    expect(component.previewFormat?.id).toBe('thermal-80');
    expect(component.previewBill?.workspace.name).toBe('Acme');
  });
});
