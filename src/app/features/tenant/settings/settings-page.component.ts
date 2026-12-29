import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TenantService } from '../../../core/tenant/tenant.service';
import { PlatformPageHeaderComponent } from '../../platform/platform-page-header/platform-page-header.component';

export interface SettingsSection {
  path: string;
  label: string;
  hint: string;
}

/** The sections of Settings, in the order they are listed. Each has a route below /home/settings. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { path: 'general', label: 'General', hint: 'Name, colour and logo' },
  { path: 'business', label: 'Business', hint: 'GST number, address, financial year and sales target' },
  { path: 'regional', label: 'Regional', hint: 'Time zone, date, time and number formats, currency symbol' },
  { path: 'documents', label: 'Documents', hint: 'Bill footer, terms and quotation validity' },
  { path: 'bill-formats', label: 'Bill formats', hint: 'Thermal, dot matrix or laser, and the paper, for each location' },
  { path: 'stock', label: 'Stock', hint: 'Selling below zero stock and the default reorder level' },
  { path: 'security', label: 'Security', hint: 'Sign people out when a screen is left idle' }
];

/**
 * Settings: one page for everything a workspace admin sets once. A list of sections sits on top and the section below is a
 * route of its own, so each can be opened and shared by address.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-settings-page',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PlatformPageHeaderComponent],
  template: `
    <app-platform-page-header eyebrow="Workspace" heading="Settings"
      intro="How your workspace looks, what it prints on bills, how dates, times and amounts are shown, and its stock and sign-in rules." />
    <nav class="sections" aria-label="Settings sections">
      @for (section of sections; track section.path) {
        <a class="section" [routerLink]="tenants.link('/home/settings/' + section.path)" routerLinkActive="is-active"
          ariaCurrentWhenActive="page" [attr.title]="section.hint">{{ section.label }}</a>
      }
    </nav>
    <router-outlet />
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .sections {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      border-block-end: 1px solid var(--tenant-line);
    }
    .section {
      margin-block-end: -1px;
      padding: 0.5rem 0.875rem;
      border-block-end: 2px solid transparent;
      color: var(--p-text-muted-color);
      font-size: 0.875rem;
      font-weight: 500;
      text-decoration: none;
      &:hover {
        color: inherit;
      }
      &.is-active {
        border-block-end-color: var(--p-primary-color);
        color: inherit;
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: -2px;
        border-radius: 4px;
      }
    }
  `
})
export class SettingsPageComponent {
  readonly tenants = inject(TenantService);
  readonly sections = SETTINGS_SECTIONS;
}
