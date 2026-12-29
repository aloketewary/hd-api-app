import { TestBed } from '@angular/core/testing';
import { ConfirmService } from '../../../../core/confirm/confirm.service';
import { Notifier } from '../../../../core/notifier.service';
import { PreferencesService } from '../preferences.service';
import { StockRulesService } from './stock-rules.service';
import { StockSettingsComponent } from './stock-settings.component';

describe('StockSettingsComponent', () => {
  let preferences: jasmine.SpyObj<PreferencesService>;
  let rules: jasmine.SpyObj<StockRulesService>;
  let notifier: jasmine.SpyObj<Notifier>;

  function create(saved: Record<string, string>) {
    preferences = jasmine.createSpyObj<PreferencesService>('PreferencesService', ['current', 'save']);
    preferences.current.and.returnValue(saved);
    preferences.save.and.resolveTo();
    rules = jasmine.createSpyObj<StockRulesService>('StockRulesService', ['applyDefaultReorderLevel']);
    rules.applyDefaultReorderLevel.and.resolveTo(3);
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [{ provide: PreferencesService, useValue: preferences }, { provide: StockRulesService, useValue: rules }, { provide: Notifier, useValue: notifier }]
    });
    return TestBed.runInInjectionContext(() => new StockSettingsComponent());
  }

  it('starts from what is saved', () => {
    expect(create({ ALLOW_NEGATIVE_STOCK: 'yes', DEFAULT_REORDER_LEVEL: '5' }).form.value).toEqual({ allowNegative: true, defaultReorderLevel: 5 });
    TestBed.resetTestingModule();
    expect(create({}).form.value).toEqual({ allowNegative: false, defaultReorderLevel: null });
  });

  it('saves the rule as yes, or clears it, and does not store a level of zero', async () => {
    const component = create({});
    component.form.patchValue({ allowNegative: true, defaultReorderLevel: 5 });
    await component.save();
    expect(preferences.save).toHaveBeenCalledWith({ ALLOW_NEGATIVE_STOCK: 'yes', DEFAULT_REORDER_LEVEL: '5' });
    component.form.patchValue({ allowNegative: false, defaultReorderLevel: 0 });
    await component.save();
    expect(preferences.save).toHaveBeenCalledWith({ ALLOW_NEGATIVE_STOCK: '', DEFAULT_REORDER_LEVEL: '' });
    expect(notifier.info).toHaveBeenCalledWith('The stock settings were saved.');
  });

  it('does not save a negative level', async () => {
    const component = create({});
    component.form.patchValue({ defaultReorderLevel: -2 });
    await component.save();
    expect(component.levelError).toBe('Use a level of 0 or more. Leave it blank for none.');
    expect(preferences.save).not.toHaveBeenCalled();
  });

  it('offers to apply the saved level only when there is one', () => {
    expect(create({}).saved).toBeNull();
    TestBed.resetTestingModule();
    expect(create({ DEFAULT_REORDER_LEVEL: '5' }).saved).toBe(5);
  });

  it('asks first, then applies the saved level and says how many items changed', async () => {
    const component = create({ DEFAULT_REORDER_LEVEL: '5' });
    const ask = spyOn(TestBed.inject(ConfirmService), 'ask').and.returnValues(Promise.resolve(false), Promise.resolve(true));
    await component.apply();
    expect(rules.applyDefaultReorderLevel).not.toHaveBeenCalled();
    await component.apply();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(rules.applyDefaultReorderLevel).toHaveBeenCalledTimes(1);
    expect(notifier.info).toHaveBeenCalledWith('3 items were given a level of 5.');
  });

  it('shows the database sentence when applying is refused', async () => {
    spyOn(console, 'error');
    const component = create({ DEFAULT_REORDER_LEVEL: '5' });
    spyOn(TestBed.inject(ConfirmService), 'ask').and.resolveTo(true);
    rules.applyDefaultReorderLevel.and.rejectWith({ code: 'P0001', message: 'You are not allowed to change settings.' });
    await component.apply();
    expect(component.saveError).toBe('You are not allowed to change settings.');
    expect(component.applying).toBeFalse();
  });
});
