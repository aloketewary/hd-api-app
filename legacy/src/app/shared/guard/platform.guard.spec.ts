import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { PlatformService } from '../../platform/service/platform.service';
import { PlatformGuard } from './platform.guard';

describe('PlatformGuard', () => {
  let guard: PlatformGuard;
  let platformSpy: jasmine.SpyObj<PlatformService>;
  let routerSpy: jasmine.SpyObj<Router>;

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
    guard = TestBed.inject(PlatformGuard);
  });

  it('lets a platform admin in', async () => {
    platformSpy.isPlatformAdmin.and.resolveTo(true);
    expect(await guard.canActivate()).toBeTrue();
  });

  it('sends everyone else to the platform login page', async () => {
    platformSpy.isPlatformAdmin.and.resolveTo(false);
    await guard.canActivate();
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/platform/login');
  });

  it('sends the visitor to login when the access check fails', async () => {
    spyOn(console, 'error');
    platformSpy.isPlatformAdmin.and.rejectWith(new Error('network down'));
    await guard.canActivate();
    expect(routerSpy.parseUrl).toHaveBeenCalledOnceWith('/platform/login');
  });
});
