import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConfirmService } from '../confirm/confirm.service';
import { Notifier } from '../notifier.service';
import { TenantService } from '../tenant/tenant.service';
import { AuthService } from './auth.service';
import { ACTIVITY_KEY, IdleSignOutService } from './idle-signout.service';

describe('IdleSignOutService', () => {
  let auth: { profile: () => unknown; signOut: jasmine.Spy };
  let router: jasmine.SpyObj<Router>;
  let notifier: jasmine.SpyObj<Notifier>;
  let confirm: ConfirmService;
  const MIN = 60_000;
  const t0 = Date.now() - 60 * MIN;

  function setup(minutes: string | null) {
    localStorage.setItem(ACTIVITY_KEY, String(t0));
    auth = { profile: () => ({ id: 'u1' }), signOut: jasmine.createSpy('signOut').and.resolveTo() };
    router = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    router.navigateByUrl.and.resolveTo(true);
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    const tenant = signal({ preferences: minutes === null ? {} : { IDLE_SIGNOUT_MINUTES: minutes } });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: Notifier, useValue: notifier },
        { provide: TenantService, useValue: { current: tenant, link: (path: string) => `/acme${path}` } }
      ]
    });
    confirm = TestBed.inject(ConfirmService);
    return TestBed.inject(IdleSignOutService);
  }

  afterEach(() => localStorage.removeItem(ACTIVITY_KEY));

  it('does nothing when the workspace has not set a time', async () => {
    const service = setup(null);
    expect(service.minutes()).toBe(0);
    expect(await service.check(t0 + 100 * MIN)).toBe('active');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('leaves a person alone while they are within the time', async () => {
    const service = setup('15');
    expect(await service.check(t0 + 10 * MIN)).toBe('active');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('asks a minute before the end, and keeps the person signed in when they say they are there', async () => {
    const service = setup('15');
    const result = service.check(t0 + 14.5 * MIN);
    await Promise.resolve();
    expect(confirm.request()?.title).toBe('Still there?');
    expect(confirm.request()?.cancelLabel).toBe('Sign out now');
    confirm.answer(true);
    expect(await result).toBe('warned');
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(Number(localStorage.getItem(ACTIVITY_KEY))).toBeGreaterThan(t0);
  });

  it('signs out when the person answers that they are not there', async () => {
    const service = setup('15');
    const result = service.check(t0 + 14.5 * MIN);
    await Promise.resolve();
    confirm.answer(false);
    await result;
    expect(auth.signOut).toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/acme/auth/login');
    expect(notifier.info).toHaveBeenCalledWith('You were signed out because the screen was idle.');
  });

  it('signs out at once when the time is already up, and goes to the sign-in page', async () => {
    const service = setup('15');
    expect(await service.check(t0 + 16 * MIN)).toBe('signed-out');
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/acme/auth/login');
  });

  it('counts activity from another tab, which is written to local storage', async () => {
    const service = setup('15');
    localStorage.setItem(ACTIVITY_KEY, String(t0 + 14 * MIN));
    expect(await service.check(t0 + 20 * MIN)).toBe('active');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('writes activity at most every few seconds', () => {
    const service = setup('15');
    localStorage.setItem(ACTIVITY_KEY, '1');
    service.touch(t0 + 10 * MIN);
    const first = localStorage.getItem(ACTIVITY_KEY);
    service.touch(t0 + 10 * MIN + 1000);
    expect(localStorage.getItem(ACTIVITY_KEY)).toBe(first);
    service.touch(t0 + 10 * MIN + 6000);
    expect(localStorage.getItem(ACTIVITY_KEY)).toBe(String(t0 + 10 * MIN + 6000));
  });

  it('says so when signing out fails, and does not go to the sign-in page', async () => {
    spyOn(console, 'error');
    const service = setup('15');
    auth.signOut.and.rejectWith(new Error('offline'));
    await service.check(t0 + 16 * MIN);
    expect(notifier.error).toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
