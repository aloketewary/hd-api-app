import { DestroyRef, Injectable, computed, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ConfirmService } from '../confirm/confirm.service';
import { Notifier } from '../notifier.service';
import { TenantService } from '../tenant/tenant.service';
import { idleSignOutMinutes } from '../tenant/tenant-display';
import { AuthService } from './auth.service';

export const ACTIVITY_KEY = 'hd.last-activity';
const WARN_BEFORE_MS = 60_000;
const CHECK_EVERY_MS = 10_000;
const WRITE_EVERY_MS = 5_000;
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * Signs a person out when a signed-in screen has sat untouched for the time the workspace chose in Settings (Security). A
 * minute before, it asks whether they are still there. The time is kept in local storage, so a second tab that is in use
 * keeps the first from signing out. Start it once from the workspace shell; it follows the setting by itself.
 */
@Injectable({ providedIn: 'root' })
export class IdleSignOutService {
  private readonly tenants = inject(TenantService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly notifier = inject(Notifier);
  private readonly destroyRef = inject(DestroyRef);

  /** Minutes of inactivity allowed, or 0 for never. */
  readonly minutes = computed(() => idleSignOutMinutes(this.tenants.current()?.preferences));

  private timer: ReturnType<typeof setInterval> | undefined;
  private lastWrite = 0;
  private warning = false;
  private running = false;
  private readonly onActivity = () => this.touch();

  private readonly follow = effect(() => {
    const minutes = this.minutes();
    const signedIn = !!this.auth.profile();
    if (minutes > 0 && signedIn) {
      this.begin();
    } else {
      this.end();
    }
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.end());
  }

  /** Records that the person did something, at most every few seconds so the storage is not written on every key. */
  touch(now = Date.now()): void {
    if (this.warning) {
      // Only the answer to the reminder counts while it is open.
      return;
    }
    if (now - this.lastWrite >= WRITE_EVERY_MS) {
      this.lastWrite = now;
      localStorage.setItem(ACTIVITY_KEY, String(now));
    }
  }

  /** What to do about the time since the last activity: nothing, ask, or sign out. Exposed for the timer and for tests. */
  async check(now = Date.now()): Promise<'active' | 'warned' | 'signed-out'> {
    const limit = this.minutes() * 60_000;
    if (limit <= 0 || this.warning) {
      return 'active';
    }
    const idle = now - this.lastActivity(now);
    if (idle >= limit) {
      await this.signOut();
      return 'signed-out';
    }
    if (idle >= limit - WARN_BEFORE_MS) {
      await this.warn(now, limit);
      return 'warned';
    }
    return 'active';
  }

  private lastActivity(now: number): number {
    const stored = Number(localStorage.getItem(ACTIVITY_KEY));
    return Number.isFinite(stored) && stored > 0 ? Math.min(stored, now) : now;
  }

  private begin(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastWrite = 0;
    this.touch();
    for (const name of EVENTS) {
      document.addEventListener(name, this.onActivity, { passive: true, capture: true });
    }
    this.timer = setInterval(() => void this.check(), CHECK_EVERY_MS);
  }

  private end(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    clearInterval(this.timer);
    for (const name of EVENTS) {
      document.removeEventListener(name, this.onActivity, { capture: true });
    }
  }

  private async warn(now: number, limit: number): Promise<void> {
    this.warning = true;
    const sooner = setTimeout(() => this.confirm.answer(false), Math.max(0, limit - (now - this.lastActivity(now))));
    try {
      const stay = await this.confirm.ask({
        title: 'Still there?',
        message: 'This screen has not been used for a while. You will be signed out in about a minute.',
        confirmLabel: 'Stay signed in',
        cancelLabel: 'Sign out now'
      });
      this.warning = false;
      if (stay) {
        this.lastWrite = 0;
        this.touch();
      } else {
        await this.signOut();
      }
    } finally {
      clearTimeout(sooner);
      this.warning = false;
    }
  }

  private async signOut(): Promise<void> {
    const loginUrl = this.tenants.link('/auth/login');
    this.end();
    try {
      await this.auth.signOut();
    } catch (error) {
      console.error('Idle sign-out failed.', error);
      this.notifier.error('You were away for a while, but signing out failed. Sign out yourself to be safe.');
      return;
    }
    await this.router.navigateByUrl(loginUrl);
    this.notifier.info('You were signed out because the screen was idle.');
  }
}
