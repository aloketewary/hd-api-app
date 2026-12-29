import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../../core/notifier.service';
import { PreferencesService } from '../preferences.service';
import { SecuritySettingsComponent, minutesLabel } from './security-settings.component';

describe('SecuritySettingsComponent', () => {
  let preferences: jasmine.SpyObj<PreferencesService>;
  let notifier: jasmine.SpyObj<Notifier>;

  function create(saved: Record<string, string>) {
    preferences = jasmine.createSpyObj<PreferencesService>('PreferencesService', ['current', 'save']);
    preferences.current.and.returnValue(saved);
    preferences.save.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({ providers: [{ provide: PreferencesService, useValue: preferences }, { provide: Notifier, useValue: notifier }] });
    return TestBed.runInInjectionContext(() => new SecuritySettingsComponent());
  }

  it('starts at never, or at the saved time', () => {
    expect(create({}).form.value).toEqual({ idle: 0 });
    TestBed.resetTestingModule();
    expect(create({ IDLE_SIGNOUT_MINUTES: '30' }).form.value).toEqual({ idle: 30 });
  });

  it('offers never and the five times, in words', () => {
    expect(create({}).choices.map(choice => choice.label)).toEqual(['Never', '15 minutes', '30 minutes', '1 hour', '2 hours', '8 hours']);
    expect(minutesLabel(60)).toBe('1 hour');
  });

  it('saves the minutes, and an empty value for never', async () => {
    const component = create({});
    component.form.patchValue({ idle: 120 });
    await component.save();
    expect(preferences.save).toHaveBeenCalledWith({ IDLE_SIGNOUT_MINUTES: '120' });
    component.form.patchValue({ idle: 0 });
    await component.save();
    expect(preferences.save).toHaveBeenCalledWith({ IDLE_SIGNOUT_MINUTES: '' });
    expect(notifier.info).toHaveBeenCalledWith('The security settings were saved.');
  });

  it('shows a plain sentence when saving fails', async () => {
    spyOn(console, 'error');
    const component = create({});
    preferences.save.and.rejectWith({ code: '42501', message: 'row-level security' });
    await component.save();
    expect(component.saveError).toBe('You are not allowed to change the settings.');
  });
});
