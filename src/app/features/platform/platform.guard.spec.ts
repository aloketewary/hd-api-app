import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { platformGuard } from './platform.guard';
import { PlatformService } from './platform.service';

describe('platformGuard', () => {
  let platformSpy: jasmine.SpyObj<PlatformService>;
  let routerSpy: jasmine.SpyObj<Router>;
  const run = () => TestBed.runInInjectionContext(() => platformGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));

  beforeEach(() => {
    platformSpy = jasmine.createSpyObj<PlatformService>('PlatformService', ['isPlatformAdmin']);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['parseUrl']);
    routerSpy.parseUrl.and.callFake((url: string) => ({ url } as unknown as UrlTree));
    TestBed.configureTestingModule({
      providers: [
        { provide: PlatformService, useValue: platformSpy },
        { provide: Router, useValue: routerSpy },
      ]
    });
  });

  it('lets a platform admin in', async () => {
    platformSpy.isPlatformAdmin.and.resolveTo(true);
    expect(await run()).toBeTrue();
  });

  it('sends everyone else to the platform login page', async () => {
    platformSpy.isPlatformAdmin.and.resolveTo(false);
    await run();
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/platform/login');
  });

  it('sends the visitor to login when the access check fails', async () => {
    spyOn(console, 'error');
    platformSpy.isPlatformAdmin.and.rejectWith(new Error('network down'));
    await run();
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/platform/login');
  });
});
