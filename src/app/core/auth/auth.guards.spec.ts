import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { TenantService } from '../tenant/tenant.service';
import { authGuard, guestGuard, permissionGuard } from './auth.guards';
import { AuthService } from './auth.service';

describe('auth guards', () => {
  let loaded: any;
  let allowed: string[];
  let routerSpy: jasmine.SpyObj<Router>;
  const state = { url: '/nandi/home/users' } as RouterStateSnapshot;
  const route = {} as ActivatedRouteSnapshot;

  beforeEach(() => {
    loaded = null;
    allowed = [];
    routerSpy = jasmine.createSpyObj<Router>('Router', ['createUrlTree', 'parseUrl']);
    routerSpy.parseUrl.and.callFake((url: string) => ({ url } as unknown as UrlTree));
    routerSpy.createUrlTree.and.callFake(((commands: string[], extras: any) => ({ commands, extras } as unknown as UrlTree)) as any);
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: routerSpy },
        { provide: AuthService, useValue: { load: () => Promise.resolve(loaded), can: (code: string) => allowed.includes(code) } },
        { provide: TenantService, useValue: { link: (path: string) => `/nandi${path}`, current: signal(null) } },
      ]
    });
  });

  it('authGuard lets a member in', async () => {
    loaded = { id: 'u1' };
    expect(await TestBed.runInInjectionContext(() => authGuard(route, state))).toBeTrue();
  });

  it('authGuard sends a visitor to the workspace login with the return URL', async () => {
    await TestBed.runInInjectionContext(() => authGuard(route, state));
    expect(routerSpy.createUrlTree).toHaveBeenCalledOnceWith(['/nandi/auth/login'], { queryParams: { returnUrl: '/nandi/home/users' } });
  });

  it('guestGuard shows the login page to a visitor and sends a member home', async () => {
    expect(await TestBed.runInInjectionContext(() => guestGuard(route, state))).toBeTrue();
    loaded = { id: 'u1' };
    await TestBed.runInInjectionContext(() => guestGuard(route, state));
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/nandi/home');
  });

  it('permissionGuard lets in a role that holds the permission and sends everyone else to the dashboard', async () => {
    allowed = ['users.manage'];
    expect(await TestBed.runInInjectionContext(() => permissionGuard('users.manage')(route, state))).toBeTrue();
    await TestBed.runInInjectionContext(() => permissionGuard('roles.manage')(route, state));
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/nandi/home/dashboard');
  });
});
