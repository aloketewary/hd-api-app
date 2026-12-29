import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantService } from '../../../core/tenant/tenant.service';
import { TenantLoginComponent } from './tenant-login.component';

describe('TenantLoginComponent', () => {
  let component: TenantLoginComponent;
  let authSpy: jasmine.SpyObj<AuthService>;
  let routerSpy: jasmine.SpyObj<Router>;
  let returnUrl: string | null;

  beforeEach(() => {
    returnUrl = null;
    authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['signIn']);
    authSpy.signIn.and.resolveTo({} as any);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    routerSpy.navigateByUrl.and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: authSpy },
        { provide: Router, useValue: routerSpy },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => returnUrl } } } },
        { provide: TenantService, useValue: { current: signal({ id: 't1', slug: 'nandi', name: 'Nandi', theme: {} }), link: (p: string) => `/nandi${p}` } },
      ]
    });
    component = TestBed.runInInjectionContext(() => new TenantLoginComponent());
  });

  function fill(): void {
    component.form.setValue({ email: ' owner@example.com ', password: 'secret-pass' });
  }

  it('does not call sign-in for an invalid form', async () => {
    await component.onSubmit();
    expect(authSpy.signIn).not.toHaveBeenCalled();
    expect(component.fieldError('email')).toBe('This field is required.');
  });

  it('signs in with a trimmed email and opens the workspace', async () => {
    fill();
    await component.onSubmit();
    expect(authSpy.signIn).toHaveBeenCalledOnceWith('owner@example.com', 'secret-pass');
    expect(routerSpy.navigateByUrl).toHaveBeenCalledOnceWith('/nandi/home');
    expect(component.busy).toBeFalse();
  });

  it('returns to the page the visitor asked for inside this workspace', async () => {
    returnUrl = '/nandi/home/users';
    fill();
    await component.onSubmit();
    expect(routerSpy.navigateByUrl).toHaveBeenCalledOnceWith('/nandi/home/users');
  });

  it('ignores a return URL that leaves the workspace', async () => {
    for (const bad of ['https://evil.example/x', '//evil.example', '/other/home', '/nandihome']) {
      routerSpy.navigateByUrl.calls.reset();
      returnUrl = bad;
      fill();
      await component.onSubmit();
      expect(routerSpy.navigateByUrl).withContext(bad).toHaveBeenCalledOnceWith('/nandi/home');
    }
  });

  it('shows the error and stays on the page when sign-in fails', async () => {
    authSpy.signIn.and.rejectWith(new Error('Invalid login credentials'));
    fill();
    await component.onSubmit();
    expect(component.errorMessage).toBe('Invalid login credentials');
    expect(routerSpy.navigateByUrl).not.toHaveBeenCalled();
    expect(component.busy).toBeFalse();
  });
});
