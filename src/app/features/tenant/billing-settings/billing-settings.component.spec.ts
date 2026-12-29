import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../core/notifier.service';
import { PreferencesService } from '../settings/preferences.service';
import { BillingSettingsComponent } from './billing-settings.component';
import { BillingSettings, BillingSettingsService, billingSettingsErrorMessage } from './billing-settings.service';

describe('BillingSettingsComponent (the Business tab)', () => {
  let service: jasmine.SpyObj<BillingSettingsService>;
  let preferences: jasmine.SpyObj<PreferencesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let component: BillingSettingsComponent;
  const stored: BillingSettings = { gstin: '', fyStartMonth: 4, timezone: 'Asia/Kolkata', monthlySalesTarget: null };

  beforeEach(async () => {
    service = jasmine.createSpyObj<BillingSettingsService>('BillingSettingsService', ['load', 'savePartial']);
    service.load.and.resolveTo(stored);
    service.savePartial.and.callFake(changes => Promise.resolve({ ...stored, ...changes }));
    preferences = jasmine.createSpyObj<PreferencesService>('PreferencesService', ['current', 'save']);
    preferences.current.and.returnValue({ BUSINESS_PHONE: '98200 11111', BUSINESS_ADDRESS: 'Shop 4, Market Road' });
    preferences.save.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: BillingSettingsService, useValue: service },
        { provide: PreferencesService, useValue: preferences },
        { provide: Notifier, useValue: notifier }
      ]
    });
    component = TestBed.runInInjectionContext(() => new BillingSettingsComponent());
    await component.load();
  });

  it('loads the stored settings and the saved contact details into the form', () => {
    expect(component.form.value).toEqual({
      gstin: '', fyStartMonth: 4, monthlySalesTarget: null, phone: '98200 11111', email: '', address: 'Shop 4, Market Road'
    });
    expect(component.loading).toBeFalse();
  });

  it('shows an error with a way to try again when loading fails', async () => {
    spyOn(console, 'error');
    service.load.and.rejectWith(new Error('offline'));
    await component.load();
    expect(component.loadError).toBe('The business settings could not be loaded. Try again.');
  });

  it('saves a GSTIN in upper case and a month, without sending the time zone', async () => {
    component.form.patchValue({ gstin: ' 27aapfu0939f1zv ', fyStartMonth: '1' });
    await component.save();
    expect(service.savePartial).toHaveBeenCalledOnceWith({ gstin: '27AAPFU0939F1ZV', fyStartMonth: 1, monthlySalesTarget: null });
    expect(notifier.info).toHaveBeenCalledWith('The business settings were saved.');
  });

  it('shows an error for a phone number that is not Indian, and for a target that is too large', () => {
    component.form.patchValue({ phone: 'call me', monthlySalesTarget: 1e15 });
    component.form.markAllAsTouched();
    expect(component.fieldError('phone')).toBe('Enter a 10-digit phone number. A +91 in front is fine.');
    expect(component.fieldError('monthlySalesTarget')).toContain('Too large.');
    component.form.patchValue({ phone: '98200 11111', monthlySalesTarget: 500000 });
    expect(component.form.valid).toBeTrue();
  });
  it('saves the phone, email and address as preferences, and an empty one clears it', async () => {
    component.form.patchValue({ phone: ' 98200 22222 ', email: '', address: 'Shop 4' });
    await component.save();
    expect(preferences.save).toHaveBeenCalledOnceWith({ BUSINESS_PHONE: ' 98200 22222 ', BUSINESS_EMAIL: '', BUSINESS_ADDRESS: 'Shop 4' });
  });

  it('saves a monthly sales target as a number, and a blank as none', async () => {
    component.form.patchValue({ monthlySalesTarget: '250000' });
    await component.save();
    expect(service.savePartial.calls.mostRecent().args[0].monthlySalesTarget).toBe(250000);
    component.form.patchValue({ monthlySalesTarget: null });
    await component.save();
    expect(service.savePartial.calls.mostRecent().args[0].monthlySalesTarget).toBeNull();
  });

  it('does not save a negative target, a bad GSTIN or a bad email', async () => {
    component.form.patchValue({ monthlySalesTarget: -1 });
    await component.save();
    expect(component.fieldError('monthlySalesTarget')).toBe('Use an amount of 0 or more. Leave it blank for no target.');
    component.form.patchValue({ monthlySalesTarget: null, gstin: '12345' });
    await component.save();
    expect(component.fieldError('gstin')).toContain('15 letters and digits');
    component.form.patchValue({ gstin: '', email: 'not-an-email' });
    await component.save();
    expect(component.fieldError('email')).toBe('Enter a valid email address.');
    expect(service.savePartial).not.toHaveBeenCalled();
  });

  it('shows the database sentence when saving is refused, and does not save the preferences', async () => {
    spyOn(console, 'error');
    service.savePartial.and.rejectWith({ code: 'P0001', message: 'Choose the month your financial year starts, from 1 to 12.' });
    await component.save();
    expect(component.saveError).toBe('Choose the month your financial year starts, from 1 to 12.');
    expect(preferences.save).not.toHaveBeenCalled();
    expect(component.saving).toBeFalse();
  });

  it('refuses a second save while one is running', async () => {
    let finish!: (value: BillingSettings) => void;
    service.savePartial.and.returnValue(new Promise<BillingSettings>(resolve => (finish = resolve)));
    const first = component.save();
    await component.save();
    expect(service.savePartial).toHaveBeenCalledTimes(1);
    finish(stored);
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

  it('shows the database sentence, or a plain fallback', () => {
    expect(billingSettingsErrorMessage({ code: 'P0001', message: 'You are not allowed to change settings.' })).toBe('You are not allowed to change settings.');
    expect(billingSettingsErrorMessage(new Error('x'))).toBe('The settings could not be saved. Try again.');
  });
});
