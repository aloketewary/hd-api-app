import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { LOGO_TYPES, logoProblem, MAX_LOGO_BYTES, SettingsService, settingsErrorMessage } from './settings.service';

describe('SettingsService', () => {
  let service: SettingsService;
  let upsert: jasmine.Spy;
  let deleteEq: jasmine.Spy;
  let upload: jasmine.Spy;
  let remove: jasmine.Spy;
  let refresh: jasmine.Spy;
  let failUpsertFor: string | null;
  const publicUrl = 'https://x.supabase.co/storage/v1/object/public/tenant-assets/t1/logo-1.png';
  const png = (size = 10) => new File([new Uint8Array(size)], 'logo.png', { type: 'image/png' });
  const current = { appName: 'Old', primaryColor: '#112233', logoUrl: 'https://x.supabase.co/storage/v1/object/public/tenant-assets/t1/logo-0.png' };

  beforeEach(() => {
    failUpsertFor = null;
    upsert = jasmine.createSpy('upsert').and.callFake((row: any) => Promise.resolve({ error: failUpsertFor === row.key ? new Error('boom') : null }));
    const deleteChain = { eq: () => ({ eq: (_c: string, key: string) => deleteEq(key) }) };
    deleteEq = jasmine.createSpy('deleteEq').and.resolveTo({ error: null });
    upload = jasmine.createSpy('upload').and.resolveTo({ error: null });
    remove = jasmine.createSpy('remove').and.resolveTo({ error: null });
    refresh = jasmine.createSpy('refreshCurrent').and.resolveTo();
    const supabase = {
      from: () => ({ upsert, delete: () => deleteChain }),
      client: { storage: { from: () => ({ upload, remove, getPublicUrl: () => ({ data: { publicUrl } }) }) } }
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: supabase },
        { provide: TenantService, useValue: { current: signal({ id: 't1' }), refreshCurrent: refresh } },
      ]
    });
    service = TestBed.inject(SettingsService);
  });

  it('uploads a new logo into the tenant folder, saves the three rows, removes the old file and refreshes the theme', async () => {
    const saved = await service.save({ appName: ' Nandi ', primaryColor: '#336699', logoFile: png(), removeLogo: false }, current);
    expect(upload.calls.mostRecent().args[0]).toMatch(/^t1\/logo-\d+\.png$/);
    expect(upload.calls.mostRecent().args[2]).toEqual({ contentType: 'image/png', upsert: false });
    expect(upsert.calls.allArgs().map(args => [args[0].key, args[0].value])).toEqual([
      ['APP_NAME', 'Nandi'], ['PRIMARY_COLOR', '#336699'], ['LOGO_URL', publicUrl]
    ]);
    expect(remove).toHaveBeenCalledWith(['t1/logo-0.png']);
    expect(refresh).toHaveBeenCalled();
    expect(saved).toEqual({ appName: 'Nandi', primaryColor: '#336699', logoUrl: publicUrl });
  });

  it('deletes the rows for empty values, so the defaults show again', async () => {
    await service.save({ appName: '', primaryColor: '', logoFile: null, removeLogo: true }, current);
    expect(upsert).not.toHaveBeenCalled();
    expect(deleteEq.calls.allArgs().map(args => args[0])).toEqual(['APP_NAME', 'PRIMARY_COLOR', 'LOGO_URL']);
    expect(remove).toHaveBeenCalledWith(['t1/logo-0.png']);
  });

  it('keeps the current logo when none is chosen', async () => {
    await service.save({ appName: 'Nandi', primaryColor: '', logoFile: null, removeLogo: false }, current);
    expect(upload).not.toHaveBeenCalled();
    expect(upsert.calls.allArgs().find(args => args[0].key === 'LOGO_URL')![0].value).toBe(current.logoUrl);
    expect(remove).not.toHaveBeenCalled();
  });

  it('removes the uploaded file again when saving the rows fails', async () => {
    failUpsertFor = 'PRIMARY_COLOR';
    await expectAsync(service.save({ appName: 'N', primaryColor: '#336699', logoFile: png(), removeLogo: false }, current)).toBeRejected();
    expect(remove).toHaveBeenCalledWith([jasmine.stringMatching(/^t1\/logo-\d+\.png$/)]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refuses a logo of the wrong type or size before uploading', async () => {
    await expectAsync(service.save({ appName: '', primaryColor: '', logoFile: new File(['x'], 'a.svg', { type: 'image/svg+xml' }), removeLogo: false }, current))
      .toBeRejectedWithError('Use a PNG, JPEG or WebP image.');
    await expectAsync(service.save({ appName: '', primaryColor: '', logoFile: png(MAX_LOGO_BYTES + 1), removeLogo: false }, current))
      .toBeRejectedWithError('The logo must be 1 MB or smaller.');
    expect(upload).not.toHaveBeenCalled();
  });

  it('checks logo files', () => {
    expect(Object.keys(LOGO_TYPES)).toEqual(['image/png', 'image/jpeg', 'image/webp']);
    expect(logoProblem(png())).toBeNull();
    expect(logoProblem(new File(['x'], 'a.gif', { type: 'image/gif' }))).toBe('Use a PNG, JPEG or WebP image.');
  });

  it('maps errors to plain text', () => {
    expect(settingsErrorMessage(new Error('The logo must be 1 MB or smaller.'))).toBe('The logo must be 1 MB or smaller.');
    expect(settingsErrorMessage({ code: '42501', message: 'x' })).toBe('You are not allowed to change the branding.');
    expect(settingsErrorMessage(new Error('boom'))).toBe('The branding could not be saved. Try again.');
  });
});
