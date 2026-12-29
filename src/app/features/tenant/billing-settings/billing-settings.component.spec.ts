import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../core/notifier.service';
import { BillingSettingsComponent } from './billing-settings.component';
import { BillingSettings, BillingSettingsService, billingSettingsErrorMessage, timeZoneNames } from './billing-settings.service';

describe('BillingSettingsComponent', () => {
  let service: jasmine.SpyObj<BillingSettingsService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let component: BillingSettingsComponent;
  const stored: BillingSettings = { gstin: '', fyStartMonth: 4, timezone: 'Asia/Kolkata' };

  beforeEach(async () => {
    service = jasmine.createSpyObj<BillingSettingsService>('BillingSettingsService', ['load', 'save']);
    service.load.and.resolveTo(stored);
    service.save.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({ providers: [{ provide: BillingSettingsService, useValue: service }, { provide: Notifier, useValue: notifier }] });
    component = TestBed.runInInjectionContext(() => new BillingSettingsComponent());
    await component.load();
  });

  it('loads the stored settings into the form', () => {
    expect(component.form.value).toEqual({ gstin: '', fyStartMonth: 4, timezone: 'Asia/Kolkata' });
    expect(component.loading).toBeFalse();
  });

  it('shows an error with a way to try again when loading fails', async () => {
    spyOn(console, 'error');
    service.load.and.rejectWith(new Error('offline'));
    await component.load();
    expect(component.loadError).toBe('The billing settings could not be loaded. Try again.');
  });

  it('saves a GSTIN in upper case, a month and a time zone, trimmed', async () => {
    component.form.patchValue({ gstin: ' 27aapfu0939f1zv ', fyStartMonth: '1', timezone: ' Asia/Dubai ' });
    await component.save();
    expect(service.save).toHaveBeenCalledOnceWith({ gstin: '27AAPFU0939F1ZV', fyStartMonth: 1, timezone: 'Asia/Dubai' });
    expect(notifier.info).toHaveBeenCalledWith('The billing settings were saved.');
    expect(component.current).toEqual({ gstin: '27AAPFU0939F1ZV', fyStartMonth: 1, timezone: 'Asia/Dubai' });
  });

  it('does not save a bad GSTIN or an empty time zone', async () => {
    component.form.patchValue({ gstin: '12345' });
    await component.save();
    expect(component.fieldError('gstin')).toContain('15 letters and digits');
    component.form.patchValue({ gstin: '', timezone: '' });
    await component.save();
    expect(component.fieldError('timezone')).toBe('This field is required.');
    expect(service.save).not.toHaveBeenCalled();
  });

  it('shows the database sentence when saving is refused', async () => {
    spyOn(console, 'error');
    service.save.and.rejectWith({ code: 'P0001', message: 'Choose a time zone from the list, for example Asia/Kolkata.' });
    component.form.patchValue({ timezone: 'Mars/Olympus' });
    await component.save();
    expect(component.saveError).toBe('Choose a time zone from the list, for example Asia/Kolkata.');
    expect(component.saving).toBeFalse();
  });

  it('refuses a second save while one is running', async () => {
    let finish!: () => void;
    service.save.and.returnValue(new Promise<void>(resolve => (finish = resolve)));
    const first = component.save();
    await component.save();
    expect(service.save).toHaveBeenCalledTimes(1);
    finish();
    await first;
  });

  it('names the financial year a bill made today would fall in, and warns when the month changes', () => {
    const now = new Date();
    component.form.patchValue({ fyStartMonth: 1 });
    expect(component.financialYearExample).toBe(String(now.getFullYear()));
    expect(component.changedYearStart).toBeTrue();
    component.form.patchValue({ fyStartMonth: 4 });
    expect(component.changedYearStart).toBeFalse();
    expect(component.financialYearExample).toMatch(/^\d{4}-\d{2}$/);
  });

  it('suggests time zones and always includes UTC', () => {
    const names = timeZoneNames();
    expect(names).toContain('UTC');
    expect(names.length).toBeGreaterThan(5);
  });

  it('shows the database sentence, or a plain fallback', () => {
    expect(billingSettingsErrorMessage({ code: 'P0001', message: 'You are not allowed to change settings.' })).toBe('You are not allowed to change settings.');
    expect(billingSettingsErrorMessage(new Error('x'))).toBe('The settings could not be saved. Try again.');
  });
});
