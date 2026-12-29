import { TestBed } from '@angular/core/testing';
import { Route, Router, UrlSegment, UrlTree } from '@angular/router';
import { tenantGuard } from './tenant.guard';
import { Tenant } from './tenant.model';
import { TenantService } from './tenant.service';

describe('tenantGuard', () => {
  let tenantsSpy: jasmine.SpyObj<TenantService>;
  let routerSpy: jasmine.SpyObj<Router>;
  const active: Tenant = { id: 't1', slug: 'nandi-hardware', name: 'Nandi Hardware', status: 'active', theme: {}, preferences: {} };
  const segments = (...paths: string[]) => paths.map(path => new UrlSegment(path, {}));
  const run = (...paths: string[]) => TestBed.runInInjectionContext(() => tenantGuard({} as Route, segments(...paths), {} as any));

  beforeEach(() => {
    tenantsSpy = jasmine.createSpyObj<TenantService>('TenantService', ['resolve', 'activate', 'rememberedSlug', 'forget']);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['parseUrl']);
    routerSpy.parseUrl.and.callFake((url: string) => ({ url } as unknown as UrlTree));
    tenantsSpy.rememberedSlug.and.returnValue(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: TenantService, useValue: tenantsSpy },
        { provide: Router, useValue: routerSpy },
      ]
    });
  });

  it('activates an active tenant and matches', async () => {
    tenantsSpy.resolve.and.resolveTo(active);
    expect(await run('Nandi-Hardware', 'auth', 'login')).toBeTrue();
    expect(tenantsSpy.resolve).toHaveBeenCalledWith('nandi-hardware');
    expect(tenantsSpy.activate).toHaveBeenCalledWith(active);
  });

  it('does not match a segment that cannot be a slug, without a lookup', async () => {
    expect(await run('a')).toBeFalse();
    expect(await run('platform')).toBeFalse();
    expect(await run('set-password')).toBeFalse();
    expect(tenantsSpy.resolve).not.toHaveBeenCalled();
  });

  it('falls through to the 404 route for an unknown tenant', async () => {
    tenantsSpy.resolve.and.resolveTo(null);
    expect(await run('nandi', 'auth', 'login')).toBeFalse();
    expect(tenantsSpy.activate).not.toHaveBeenCalled();
  });

  it('falls through to the 404 route for a suspended tenant', async () => {
    tenantsSpy.resolve.and.resolveTo({ ...active, status: 'suspended' });
    expect(await run('nandi-hardware', 'home')).toBeFalse();
    expect(tenantsSpy.activate).not.toHaveBeenCalled();
  });

  it('forgets a remembered slug that no longer exists', async () => {
    tenantsSpy.resolve.and.resolveTo(null);
    tenantsSpy.rememberedSlug.and.returnValue('nandi');
    await run('nandi', 'home');
    expect(tenantsSpy.forget).toHaveBeenCalled();
  });

  it('shows the status error screen when the lookup fails', async () => {
    spyOn(console, 'error');
    tenantsSpy.resolve.and.rejectWith(new Error('network down'));
    await run('nandi', 'home');
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/status-error');
  });
});
