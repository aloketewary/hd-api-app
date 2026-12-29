import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { UnitsComponent } from './units.component';
import { UnitRow, UnitsService, unitErrorMessage } from './units.service';

describe('UnitsComponent', () => {
  let component: UnitsComponent;
  let unitsSpy: jasmine.SpyObj<UnitsService>;
  let notifierSpy: jasmine.SpyObj<Notifier>;
  const rows: UnitRow[] = [
    { id: 'g', name: 'Gram', symbol: 'g', localName: null, baseUnitId: null, factor: null },
    { id: 'kg', name: 'Kilogram', symbol: 'kg', localName: null, baseUnitId: 'g', factor: 1000 }
  ];

  beforeEach(() => {
    unitsSpy = jasmine.createSpyObj<UnitsService>('UnitsService', ['list', 'create', 'update', 'remove']);
    unitsSpy.list.and.resolveTo(rows);
    unitsSpy.create.and.resolveTo();
    unitsSpy.update.and.resolveTo();
    unitsSpy.remove.and.resolveTo();
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: UnitsService, useValue: unitsSpy },
        { provide: Notifier, useValue: notifierSpy },
        { provide: AuthService, useValue: { can: () => true } },
      ]
    });
    component = TestBed.runInInjectionContext(() => new UnitsComponent());
  });

  it('loads units and describes a defined one', async () => {
    await component.load();
    expect(component.rows.length).toBe(2);
    expect(component.definition(rows[1])).toBe('1 kg = 1000 g');
    expect(component.definition(rows[0])).toBe('');
  });

  it('offers every other unit as a base, not the one being edited', async () => {
    await component.load();
    component.edit(rows[1]);
    expect(component.baseOptions.map(unit => unit.id)).toEqual(['g']);
  });

  it('does not save an unnamed unit or a definition without a factor', async () => {
    await component.load();
    await component.save();
    expect(unitsSpy.create).not.toHaveBeenCalled();
    component.form.setValue({ name: 'Box', symbol: 'box', localName: '', baseUnitId: 'g', factor: null });
    await component.save();
    expect(unitsSpy.create).not.toHaveBeenCalled();
    expect(component.fieldError('factor')).toBe('Enter a factor above zero.');
  });

  it('creates a plain unit and a defined unit', async () => {
    await component.load();
    component.form.setValue({ name: ' Box ', symbol: ' box ', localName: '', baseUnitId: null, factor: 5 });
    await component.save();
    expect(unitsSpy.create).toHaveBeenCalledWith({ name: 'Box', symbol: 'box', localName: null, baseUnitId: null, factor: null });
    component.form.setValue({ name: 'Tonne', symbol: 't', localName: '', baseUnitId: 'kg', factor: '1000' });
    await component.save();
    expect(unitsSpy.create).toHaveBeenCalledWith({ name: 'Tonne', symbol: 't', localName: null, baseUnitId: 'kg', factor: 1000 });
    expect(notifierSpy.info).toHaveBeenCalledWith('Tonne was saved.');
  });

  it('updates the unit being edited', async () => {
    await component.load();
    component.edit(rows[0]);
    component.form.patchValue({ name: 'Gramme' });
    await component.save();
    expect(unitsSpy.update).toHaveBeenCalledOnceWith('g', { name: 'Gramme', symbol: 'g', localName: null, baseUnitId: null, factor: null });
  });

  it('shows a plain message when saving fails', async () => {
    spyOn(console, 'error');
    unitsSpy.create.and.rejectWith({ code: '23505', message: 'duplicate key' });
    component.form.setValue({ name: 'Box', symbol: 'pc', localName: '', baseUnitId: null, factor: null });
    await component.save();
    expect(component.saveError).toBe('A unit with this symbol already exists.');
    expect(component.saving).toBeFalse();
  });

  it('asks before deleting and explains a unit that is in use', async () => {
    await component.load();
    spyOn(TestBed.inject(ConfirmService), 'ask').and.returnValues(Promise.resolve(false), Promise.resolve(true));
    await component.remove(rows[0]);
    expect(unitsSpy.remove).not.toHaveBeenCalled();
    spyOn(console, 'error');
    unitsSpy.remove.and.rejectWith({ code: '23503', message: 'fk' });
    await component.remove(rows[0]);
    expect(notifierSpy.error).toHaveBeenCalledWith('This unit is used by products or by another unit. Change those first.');
  });

  it('maps the common database errors', () => {
    expect(unitErrorMessage({ code: '23514' })).toBe('Give a base unit and a factor above zero, or leave both empty.');
    expect(unitErrorMessage({ code: '42501' })).toBe('You are not allowed to change units.');
    expect(unitErrorMessage(new Error('boom'))).toBe('The unit could not be saved. Try again.');
  });

  it('saves the name in the shop\'s own language, and defines a dozen as 12 pieces', async () => {
    unitsSpy.list.and.resolveTo([
      ...rows,
      { id: 'pc', name: 'Piece', symbol: 'pc', localName: null, baseUnitId: null, factor: null }
    ]);
    await component.load();
    component.form.setValue({ name: 'Dozen', symbol: 'dz', localName: ' Darjan ', baseUnitId: 'pc', factor: '12' });
    await component.save();
    expect(unitsSpy.create).toHaveBeenCalledWith({ name: 'Dozen', symbol: 'dz', localName: 'Darjan', baseUnitId: 'pc', factor: 12 });
    expect(component.definition({ id: 'dz', name: 'Dozen', symbol: 'dz', localName: 'Darjan', baseUnitId: 'pc', factor: 12 })).toBe('1 dz = 12 pc');
  });
});
