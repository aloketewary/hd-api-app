import { TestBed } from '@angular/core/testing';
import { DEFAULT_DISPLAY, configureDisplay } from '../../../../core/format/display-format';
import { Notifier } from '../../../../core/notifier.service';
import { BillingSettingsService } from '../../billing-settings/billing-settings.service';
import { PreferencesService } from '../preferences.service';
import { RegionalSettingsComponent } from './regional-settings.component';

describe('RegionalSettingsComponent', () => {
  let billing: jasmine.SpyObj<BillingSettingsService>;
  let preferences: jasmine.SpyObj<PreferencesService>;
  let notifier: jasmine.SpyObj<Notifier>;
  let component: RegionalSettingsComponent;

  beforeEach(async () => {
    billing = jasmine.createSpyObj<BillingSettingsService>('BillingSettingsService', ['load', 'savePartial']);
    billing.load.and.resolveTo({ gstin: '', fyStartMonth: 4, timezone: 'Asia/Kolkata', monthlySalesTarget: null });
    billing.savePartial.and.resolveTo({ gstin: '', fyStartMonth: 4, timezone: 'Asia/Dubai', monthlySalesTarget: null });
    preferences = jasmine.createSpyObj<PreferencesService>('PreferencesService', ['current', 'save']);
    preferences.current.and.returnValue({ DATE_FORMAT: 'dmy', CURRENCY_SYMBOL: '₹' });
    preferences.save.and.resolveTo();
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: BillingSettingsService, useValue: billing },
        { provide: PreferencesService, useValue: preferences },
        { provide: Notifier, useValue: notifier }
      ]
    });
    component = TestBed.runInInjectionContext(() => new RegionalSettingsComponent());
    await component.load();
  });

  afterEach(() => configureDisplay(DEFAULT_DISPLAY));

  it('loads the time zone and the saved formats, and shows the rest as following the browser', () => {
    expect(component.form.value).toEqual({ timezone: 'Asia/Kolkata', dateFormat: 'dmy', timeFormat: 'auto', numberFormat: 'auto', currencySymbol: '₹' });
    expect(component.loading).toBeFalse();
  });

  it('saves the time zone and the formats, and clears a format set back to the browser', async () => {
    component.form.patchValue({ timezone: ' Asia/Dubai ', dateFormat: 'auto', timeFormat: '24h', numberFormat: 'indian', currencySymbol: ' Rs ' });
    await component.save();
    expect(billing.savePartial).toHaveBeenCalledOnceWith({ timezone: 'Asia/Dubai' });
    expect(preferences.save).toHaveBeenCalledOnceWith({ DATE_FORMAT: '', TIME_FORMAT: '24h', NUMBER_FORMAT: 'indian', CURRENCY_SYMBOL: 'Rs' });
    expect(notifier.info).toHaveBeenCalledWith('The regional settings were saved.');
  });

  it('previews a choice before it is saved, without changing the app', () => {
    component.form.patchValue({ dateFormat: 'ymd', timeFormat: '24h', numberFormat: 'indian', currencySymbol: '₹' });
    expect(component.preview.dateTime).toMatch(/^\d{4}-\d{2}-\d{2}, \d{2}:\d{2}$/);
    expect(component.preview.amount).toBe('₹12,34,567.50');
  });

  it('does not save without a time zone', async () => {
    component.form.patchValue({ timezone: '  ' });
    await component.save();
    expect(component.fieldError('timezone')).toBe('This field is required.');
    expect(billing.savePartial).not.toHaveBeenCalled();
  });

  it('shows the database sentence for a time zone it refuses, and keeps the preferences unsaved', async () => {
    spyOn(console, 'error');
    billing.savePartial.and.rejectWith({ code: 'P0001', message: 'Choose a time zone from the list, for example Asia/Kolkata.' });
    await component.save();
    expect(component.saveError).toBe('Choose a time zone from the list, for example Asia/Kolkata.');
    expect(preferences.save).not.toHaveBeenCalled();
  });

  it('says so when the settings cannot be loaded', async () => {
    spyOn(console, 'error');
    billing.load.and.rejectWith(new Error('offline'));
    await component.load();
    expect(component.loadError).toBe('The regional settings could not be loaded. Try again.');
  });
});
