import { TestBed } from '@angular/core/testing';
import { Route, Router, UrlSegment, UrlTree } from '@angular/router';
import { Tenant } from '../model/tenant';
import { TenantService } from '../service/tenant/tenant.service';
import { TenantGuard } from './tenant.guard';

describe('TenantGuard', () => {
  let guard: TenantGuard;
  let tenantsSpy: jasmine.SpyObj<TenantService>;
  let routerSpy: jasmine.SpyObj<Router>;
  const active: Tenant = { id: 't1', slug: 'nandi-hardware', name: 'Nandi Hardware', status: 'active', theme: {}, config: {} };
  const suspended: Tenant = { ...active, status: 'suspended' };
  const segments = (...paths: string[]) => paths.map(path => new UrlSegment(path, {}));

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
    guard = TestBed.inject(TenantGuard);
  });

  it('activates an active tenant and matches', async () => {
    tenantsSpy.resolve.and.resolveTo(active);
    expect(await guard.canMatch({} as Route, segments('Nandi-Hardware', 'auth', 'login'))).toBeTrue();
    expect(tenantsSpy.resolve).toHaveBeenCalledWith('nandi-hardware');
    expect(tenantsSpy.activate).toHaveBeenCalledWith(active);
  });

  it('does not match a segment that cannot be a slug, without a lookup', async () => {
    expect(await guard.canMatch({} as Route, segments('a'))).toBeFalse();
    expect(await guard.canMatch({} as Route, segments('platform'))).toBeFalse();
    expect(await guard.canMatch({} as Route, segments('setup'))).toBeFalse();
    expect(tenantsSpy.resolve).not.toHaveBeenCalled();
  });

  it('falls through to the 404 route for an unknown tenant', async () => {
    tenantsSpy.resolve.and.resolveTo(null);
    expect(await guard.canMatch({} as Route, segments('nandi', 'auth', 'login'))).toBeFalse();
    expect(tenantsSpy.activate).not.toHaveBeenCalled();
  });

  it('falls through to the 404 route for a suspended tenant', async () => {
    tenantsSpy.resolve.and.resolveTo(suspended);
    expect(await guard.canMatch({} as Route, segments('nandi-hardware', 'home'))).toBeFalse();
    expect(tenantsSpy.activate).not.toHaveBeenCalled();
  });

  it('forgets a remembered slug that no longer exists', async () => {
    tenantsSpy.resolve.and.resolveTo(null);
    tenantsSpy.rememberedSlug.and.returnValue('nandi');
    await guard.canMatch({} as Route, segments('nandi', 'home'));
    expect(tenantsSpy.forget).toHaveBeenCalled();
  });

  it('shows the status error screen when the lookup fails', async () => {
    spyOn(console, 'error');
    tenantsSpy.resolve.and.rejectWith(new Error('network down'));
    await guard.canMatch({} as Route, segments('nandi', 'home'));
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/status-error');
  });
});
