import { Injectable, signal } from '@angular/core';
import { applyPrimaryContrast } from '../tenant/tenant-theme';

const STORAGE_KEY = 'hd.dark-mode';
const DARK_CLASS = 'app-dark-theme';

/**
 * Dark mode for the whole app. Starts from the saved choice, or from the system setting, and puts a class on <html>
 * that both Optimus and the page styles read.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly dark = signal(false);

  constructor() {
    // Pages without a workspace (landing, platform) never run applyTenantTheme.
    applyPrimaryContrast(null);
    const saved = localStorage.getItem(STORAGE_KEY);
    const system = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
    this.set(saved === null ? system : saved === 'true', false);
  }

  toggle(): void {
    this.set(!this.dark(), true);
  }

  private set(dark: boolean, save: boolean): void {
    this.dark.set(dark);
    document.documentElement.classList.toggle(DARK_CLASS, dark);
    if (save) {
      localStorage.setItem(STORAGE_KEY, String(dark));
    }
  }
}
