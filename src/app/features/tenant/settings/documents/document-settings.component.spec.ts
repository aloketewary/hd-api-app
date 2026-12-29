import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../../core/notifier.service';
import { PreferencesService } from '../preferences.service';
import { DocumentSettingsComponent } from './document-settings.component';

describe('DocumentSettingsComponent', () => {
  let preferences: jasmine.SpyObj<PreferencesService>;
  let notifier: jasmine.SpyObj<Notifier>;

  function create(saved: Record<string, string>) {
    preferences = jasmine.createSpyObj<PreferencesService>('PreferencesService', ['current', 'save']);
    preferences.current.and.returnValue(saved);
    preferences.save.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({ providers: [{ provide: PreferencesService, useValue: preferences }, { provide: Notifier, useValue: notifier }] });
    return TestBed.runInInjectionContext(() => new DocumentSettingsComponent());
  }

  it('starts from what is saved, and from seven days when nothing is', () => {
    expect(create({ BILL_FOOTER: 'Visit again', BILL_TERMS: 'No returns.', QUOTE_VALID_DAYS: '15' }).form.value)
      .toEqual({ footer: 'Visit again', terms: 'No returns.', quoteValidDays: 15 });
    TestBed.resetTestingModule();
    expect(create({}).form.value).toEqual({ footer: '', terms: '', quoteValidDays: 7 });
  });

  it('saves the footer and terms, and does not store the default validity', async () => {
    const component = create({});
    component.form.patchValue({ footer: ' Visit again ', terms: 'No returns.', quoteValidDays: 7 });
    await component.save();
    expect(preferences.save).toHaveBeenCalledOnceWith({ BILL_FOOTER: ' Visit again ', BILL_TERMS: 'No returns.', QUOTE_VALID_DAYS: '' });
    component.form.patchValue({ quoteValidDays: 30 });
    await component.save();
    expect(preferences.save.calls.mostRecent().args[0]['QUOTE_VALID_DAYS']).toBe('30');
    expect(notifier.info).toHaveBeenCalledWith('The document settings were saved.');
  });

  it('does not save a footer that is too long', async () => {
    const component = create({});
    component.form.patchValue({ footer: 'x'.repeat(201) });
    await component.save();
    expect(component.fieldError('footer')).toBe('Use 200 characters at most.');
    expect(preferences.save).not.toHaveBeenCalled();
  });

  it('shows a plain sentence when saving fails', async () => {
    spyOn(console, 'error');
    const component = create({});
    preferences.save.and.rejectWith({ code: '23514', message: 'check' });
    await component.save();
    expect(component.saveError).toContain('not allowed');
    expect(component.saving).toBeFalse();
  });
});
