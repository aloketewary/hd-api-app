import { TestBed } from '@angular/core/testing';
import { Route, Router, UrlSegment } from '@angular/router';
import { SetupService } from '../../setup/service/setup.service';
import { SetupRequiredGuard } from './setup-required.guard';

describe('SetupRequiredGuard', () => {
  let guard: SetupRequiredGuard;
  let setupSpy: jasmine.SpyObj<SetupService>;
  let routerSpy: jasmine.SpyObj<Router>;

  beforeEach(() => {
    setupSpy = jasmine.createSpyObj<SetupService>('SetupService', ['getStatus']);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);

    TestBed.configureTestingModule({
      providers: [
        { provide: SetupService, useValue: setupSpy },
        { provide: Router, useValue: routerSpy },
      ]
    });
    guard = TestBed.inject(SetupRequiredGuard);
  });

  it('should be created', () => {
    expect(guard).toBeTruthy();
  });

  it('should return false and navigate to /setup when setup is not completed', async () => {
    setupSpy.getStatus.and.resolveTo(false);

    const result = await guard.canLoad({} as Route, [] as UrlSegment[]);

    expect(result).toBeFalse();
    expect(routerSpy.navigate).toHaveBeenCalledOnceWith(['/setup']);
  });

  it('should return true and not navigate when setup is completed', async () => {
    setupSpy.getStatus.and.resolveTo(true);

    const result = await guard.canLoad({} as Route, [] as UrlSegment[]);

    expect(result).toBeTrue();
    expect(routerSpy.navigate).not.toHaveBeenCalled();
  });

  it('should return false and navigate to /status-error when the status cannot be read', async () => {
    const consoleSpy = spyOn(console, 'error');
    setupSpy.getStatus.and.rejectWith(new Error('network down'));

    const result = await guard.canLoad({} as Route, [] as UrlSegment[]);

    expect(result).toBeFalse();
    expect(routerSpy.navigate).toHaveBeenCalledOnceWith(['/status-error']);
    expect(routerSpy.navigate).not.toHaveBeenCalledWith(['/setup']);
    expect(consoleSpy).toHaveBeenCalled();
  });
});
