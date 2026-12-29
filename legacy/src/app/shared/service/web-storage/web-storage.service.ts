import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { delay, filter } from 'rxjs/operators';

/**
 * Key prefix used by the previous ngx-store library. Keeping it means values
 * written before the upgrade (login cookie, local and session data) still read back.
 */
const KEY_PREFIX = 'ngx_';

/** Change notification for a storage key, emitted after writes and removals made in this tab. */
export interface WebStorageChange {
  key: string;
  newValue: unknown;
}

/**
 * Typed wrapper over localStorage, sessionStorage and document.cookie.
 * Values are stored as JSON, matching the format the app already has on disk.
 */
@Injectable({
  providedIn: 'root'
})
export class WebStorageService {
  private readonly changes = new Subject<WebStorageChange>();

  getLocal<T = any>(key: string): T {
    return this.read<T>(() => localStorage.getItem(this.prefixed(key)));
  }

  setLocal<T>(key: string, value: T): void {
    localStorage.setItem(this.prefixed(key), this.serialize(value));
    this.changes.next({ key: this.prefixed(key), newValue: value });
  }

  removeLocal(key: string): void {
    localStorage.removeItem(this.prefixed(key));
    this.changes.next({ key: this.prefixed(key), newValue: null });
  }

  getSession<T = any>(key: string): T {
    return this.read<T>(() => sessionStorage.getItem(this.prefixed(key)));
  }

  setSession<T>(key: string, value: T): void {
    sessionStorage.setItem(this.prefixed(key), this.serialize(value));
    this.changes.next({ key: this.prefixed(key), newValue: value });
  }

  removeSession(key: string): void {
    sessionStorage.removeItem(this.prefixed(key));
    this.changes.next({ key: this.prefixed(key), newValue: null });
  }

  getCookie<T = any>(key: string): T {
    const name = this.prefixed(key);
    const entry = document.cookie
      .split(';')
      .map(part => part.trim())
      .find(part => part.startsWith(name + '='));
    if (entry === undefined) {
      return null;
    }
    return this.read<T>(() => entry.substring(name.length + 1));
  }

  /**
   * Writes a cookie. Pass `null` as expiry for a cookie that lasts until 2099, or a Date for an explicit expiry.
   * Without an expiry the cookie is a session cookie.
   */
  setCookie<T>(key: string, value: T, expires?: Date | null): void {
    const name = this.prefixed(key);
    let expiry = '';
    if (expires instanceof Date) {
      expiry = `expires=${expires.toUTCString()};`;
    } else if (expires === null) {
      expiry = 'expires=Fri, 18 Dec 2099 12:00:00 GMT;';
    }
    document.cookie = `${name}=${this.serialize(value)};${expiry}path=/;`;
    this.changes.next({ key: name, newValue: value });
  }

  removeCookie(key: string): void {
    const name = this.prefixed(key);
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/;`;
    this.changes.next({ key: name, newValue: null });
  }

  /**
   * Emits when a storage key containing `key` is written or removed in this tab.
   * Emissions are delayed by 30 ms, as the previous library did.
   */
  observe(key: string): Observable<WebStorageChange> {
    return this.changes.pipe(
      filter(change => change.key.indexOf(key) !== -1),
      delay(30)
    );
  }

  private prefixed(key: string): string {
    return `${KEY_PREFIX}${key}`;
  }

  private serialize(value: unknown): string {
    return JSON.stringify(value);
  }

  private read<T>(readRaw: () => string | null): T {
    const raw = readRaw();
    if (raw === null || raw === undefined) {
      return null;
    }
    if (raw === 'undefined') {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch (e) {
      return raw as unknown as T;
    }
  }
}
