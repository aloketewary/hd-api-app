import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeService } from '../../core/theme/theme.service';
import { UI } from '../../core/ui';

export interface AuthFeature {
  /** PrimeIcons name, for example "building". */
  icon: string;
  title: string;
  text: string;
}

/**
 * Focuses the first field that failed validation, so a keyboard or screen reader user lands on the problem.
 * Call it after a failed submit. It waits one tick for Angular to render aria-invalid.
 */
export function focusFirstInvalid(): void {
  setTimeout(() => document.querySelector<HTMLElement>('.auth-card [aria-invalid="true"]')?.focus());
}

/**
 * Frame of the sign-in and set-password pages: the form column on the left, a brand panel on the right
 * (hidden on narrow screens). Put the form in the content. Styles are global, in auth-ui.scss, so the form
 * fields can share them.
 */
@Component({
  selector: 'app-auth-layout',
  templateUrl: './auth-layout.component.html',
  imports: [RouterLink, ...UI]
})
export class AuthLayoutComponent {
  readonly theme = inject(ThemeService);
  readonly name = input.required<string>();
  readonly logoUrl = input<string | null>(null);
  /** Small label above the headline on the brand panel. */
  readonly eyebrow = input('');
  readonly headline = input('');
  readonly intro = input('');
  readonly features = input<readonly AuthFeature[]>([]);
  readonly footer = input('');
  readonly homeLink = input('/');
}
