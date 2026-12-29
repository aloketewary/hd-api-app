import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { environment } from 'src/environments/environment';
import { DataHandlerService } from '../handler/data-handler.service';
import { ConfigLoaderService } from '../loader/config-loader.service';
import { SupabaseService } from '../supabase/supabase.service';
import { WebStorageService } from '../web-storage/web-storage.service';
import { TenantService } from './tenant.service';

describe('TenantService', () => {
  let service: TenantService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let configSpy: jasmine.SpyObj<ConfigLoaderService>;
  let titleSpy: jasmine.SpyObj<Title>;
  let storage: WebStorageService;
  const logo = `${environment.SUPABASE_URL}/storage/v1/object/public/tenant-assets/t1/logo.png`;
  const row = {
    id: 't1', slug: 'nandi-hardware', name: 'Nandi Hardware', status: 'active',
    branding: [
      { key: 'PRIMARY_COLOR', value: '#336699', usedFor: 'BRANDING' },
      { key: 'APP_NAME', value: 'Nandi', usedFor: 'BRANDING' },
      { key: 'LOGO_URL', value: logo, usedFor: 'BRANDING' },
      { key: 'RETRY_TIME', value: '5', usedFor: 'PREFERENCE' }
    ]
  };

  beforeEach(() => {
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    configSpy = jasmine.createSpyObj<ConfigLoaderService>('ConfigLoaderService', ['applyOverrides']);
    titleSpy = jasmine.createSpyObj<Title>('Title', ['setTitle']);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: supabaseSpy },
        { provide: ConfigLoaderService, useValue: configSpy },
        { provide: Title, useValue: titleSpy },
      ]
    });
    storage = TestBed.inject(WebStorageService);
    storage.removeLocal('TENANT_SLUG');
    service = TestBed.inject(TenantService);
  });

  afterEach(() => {
    storage.removeLocal('TENANT_SLUG');
    document.getElementById('tenant-theme')?.remove();
  });

  it('looks a tenant up once and then serves it from the cache', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: row, error: null } as any);
    expect((await service.resolve('Nandi-Hardware')).slug).toBe('nandi-hardware');
    await service.resolve('nandi-hardware');
    expect(supabaseSpy.rpc).toHaveBeenCalledOnceWith('get_tenant', { p_slug: 'nandi-hardware' });
  });

  it('maps public configs to theme and config overrides', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: row, error: null } as any);
    const tenant = await service.resolve('nandi-hardware');
    expect(tenant.theme).toEqual({ primaryColor: '#336699', appName: 'Nandi', logoUrl: logo });
    expect(tenant.config).toEqual({ RETRY_TIME: '5' });
  });

  it('drops a logo that is outside the tenant folder', async () => {
    const outside = { ...row, branding: [
      { key: 'LOGO_URL', value: 'https://evil.example/pixel.png', usedFor: 'BRANDING' },
      { key: 'LOGO_URL', value: `${environment.SUPABASE_URL}/storage/v1/object/public/tenant-assets/other-tenant/logo.png`, usedFor: 'BRANDING' }
    ] };
    supabaseSpy.rpc.and.resolveTo({ data: outside, error: null } as any);
    expect((await service.resolve('nandi-hardware')).theme.logoUrl).toBeUndefined();
  });

  it('returns null for an unknown tenant and does not cache the miss', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: null, error: null } as any);
    expect(await service.resolve('nobody')).toBeNull();
    await service.resolve('nobody');
    expect(supabaseSpy.rpc).toHaveBeenCalledTimes(2);
  });

  it('returns a suspended tenant but does not cache it', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: { ...row, status: 'suspended' }, error: null } as any);
    expect((await service.resolve('nandi-hardware')).status).toBe('suspended');
    await service.resolve('nandi-hardware');
    expect(supabaseSpy.rpc).toHaveBeenCalledTimes(2);
  });

  it('throws the Supabase error', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: null, error: new Error('boom') } as any);
    await expectAsync(service.resolve('nandi')).toBeRejectedWithError('boom');
  });

  it('activates a tenant: remembers it, applies theme, config and name', async () => {
    supabaseSpy.rpc.and.resolveTo({ data: row, error: null } as any);
    const tenant = await service.resolve('nandi-hardware');
    service.activate(tenant);
    expect(service.rememberedSlug()).toBe('nandi-hardware');
    expect(configSpy.applyOverrides).toHaveBeenCalledOnceWith({ RETRY_TIME: '5' });
    expect(titleSpy.setTitle).toHaveBeenCalledWith('Nandi');
    expect(TestBed.inject(DataHandlerService).projectName).toBe('Nandi');
    expect(document.getElementById('tenant-theme')).not.toBeNull();
  });

  it('builds tenant-prefixed links, and "/" when no tenant is known', async () => {
    expect(service.link('/home/dashboard')).toBe('/');
    supabaseSpy.rpc.and.resolveTo({ data: row, error: null } as any);
    service.activate(await service.resolve('nandi-hardware'));
    expect(service.link('/home/dashboard')).toBe('/nandi-hardware/home/dashboard');
    expect(service.link('auth/login')).toBe('/nandi-hardware/auth/login');
  });
});
