import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  afterEach(() => {
    localStorage.removeItem('hd.dark-mode');
    document.documentElement.classList.remove('app-dark-theme');
  });

  it('uses the saved choice over the system setting', () => {
    localStorage.setItem('hd.dark-mode', 'true');
    const service = TestBed.inject(ThemeService);
    expect(service.dark()).toBeTrue();
    expect(document.documentElement.classList.contains('app-dark-theme')).toBeTrue();
  });

  it('toggles, saves the choice and updates the page class', () => {
    localStorage.setItem('hd.dark-mode', 'false');
    const service = TestBed.inject(ThemeService);
    service.toggle();
    expect(service.dark()).toBeTrue();
    expect(localStorage.getItem('hd.dark-mode')).toBe('true');
    service.toggle();
    expect(document.documentElement.classList.contains('app-dark-theme')).toBeFalse();
  });
});
