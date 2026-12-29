import { TestBed } from '@angular/core/testing';
import { Notifier } from '../../../core/notifier.service';
import { SettingsComponent } from './settings.component';
import { SettingsService } from './settings.service';

describe('SettingsComponent', () => {
  let component: SettingsComponent;
  let settingsSpy: jasmine.SpyObj<SettingsService>;
  let notifierSpy: jasmine.SpyObj<Notifier>;
  const loaded = { appName: 'Nandi', primaryColor: '#336699', logoUrl: 'https://x/storage/v1/object/public/tenant-assets/t1/logo.png' };

  beforeEach(() => {
    settingsSpy = jasmine.createSpyObj<SettingsService>('SettingsService', ['load', 'save']);
    settingsSpy.load.and.resolveTo(loaded);
    settingsSpy.save.and.callFake((request: any) => Promise.resolve({ appName: request.appName, primaryColor: request.primaryColor, logoUrl: request.removeLogo ? '' : loaded.logoUrl }));
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: SettingsService, useValue: settingsSpy },
        { provide: Notifier, useValue: notifierSpy },
      ]
    });
    component = TestBed.runInInjectionContext(() => new SettingsComponent());
  });

  function logo(type: string, size = 100): HTMLInputElement {
    return { files: [new File([new Uint8Array(size)], 'logo', { type })], value: 'x' } as unknown as HTMLInputElement;
  }

  it('loads the saved branding into the form', async () => {
    await component.load();
    expect(component.form.getRawValue()).toEqual({ appName: 'Nandi', useDefaultColor: false, primaryColor: '#336699' });
    expect(component.form.controls['primaryColor'].enabled).toBeTrue();
    expect(component.shownLogo).toBe(loaded.logoUrl);
  });

  it('shows the default colour option when no colour is saved', async () => {
    settingsSpy.load.and.resolveTo({ appName: '', primaryColor: '', logoUrl: '' });
    await component.load();
    expect(component.form.value.useDefaultColor).toBeTrue();
    expect(component.form.controls['primaryColor'].disabled).toBeTrue();
    expect(component.shownLogo).toBeNull();
  });

  it('shows an error when loading fails', async () => {
    spyOn(console, 'error');
    settingsSpy.load.and.rejectWith(new Error('boom'));
    await component.load();
    expect(component.loadError).toBe('The branding could not be loaded. Try again.');
  });

  it('rejects a logo of the wrong type or size and keeps the current one', async () => {
    await component.load();
    component.onLogoChosen(logo('image/gif'));
    expect(component.logoError).toBe('Use a PNG, JPEG or WebP image.');
    component.onLogoChosen(logo('image/png', 2 * 1024 * 1024));
    expect(component.logoError).toBe('The logo must be 1 MB or smaller.');
    expect(component.logoFile).toBeNull();
    expect(component.shownLogo).toBe(loaded.logoUrl);
  });

  it('previews a chosen logo and sends it on save', async () => {
    await component.load();
    component.onLogoChosen(logo('image/png'));
    expect(component.logoFile).not.toBeNull();
    expect(component.shownLogo).toContain('blob:');
    await component.save();
    expect(settingsSpy.save).toHaveBeenCalledWith(jasmine.objectContaining({ appName: 'Nandi', primaryColor: '#336699', removeLogo: false }), loaded);
    expect((settingsSpy.save.calls.mostRecent().args[0] as any).logoFile).toBeTruthy();
    expect(notifierSpy.info).toHaveBeenCalledWith('The branding was saved.');
    expect(component.logoFile).toBeNull();
  });

  it('removes the logo and saves an empty colour when the default is chosen', async () => {
    component.ngOnInit();
    await component.load();
    component.clearLogo();
    expect(component.shownLogo).toBeNull();
    component.form.patchValue({ useDefaultColor: true });
    await component.save();
    expect(settingsSpy.save).toHaveBeenCalledWith(jasmine.objectContaining({ primaryColor: '', removeLogo: true, logoFile: null }), loaded);
  });

  it('shows a plain message when saving fails', async () => {
    spyOn(console, 'error');
    settingsSpy.save.and.rejectWith({ code: '42501', message: 'row-level security' });
    await component.load();
    await component.save();
    expect(component.saveError).toBe('You are not allowed to change the branding.');
    expect(component.saving).toBeFalse();
  });

  it('does not save a display name that is too long', async () => {
    await component.load();
    component.form.patchValue({ appName: 'x'.repeat(61) });
    await component.save();
    expect(settingsSpy.save).not.toHaveBeenCalled();
  });
});
