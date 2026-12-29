import { afterNextRender, Component, DestroyRef, ElementRef, inject, input, NgZone } from '@angular/core';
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  readonly name = input.required<string>();
  readonly logoUrl = input<string | null>(null);
  /** Small label above the headline on the brand panel. */
  readonly eyebrow = input('');
  readonly headline = input('');
  readonly intro = input('');
  readonly features = input<readonly AuthFeature[]>([]);
  readonly footer = input('');
  readonly homeLink = input('/');

  constructor() {
    afterNextRender(() => this.trackPointer());
  }

  /**
   * Feedback for the brand panel: a soft light follows the pointer, and each feature card lights its own edge.
   * It only sets CSS variables (no Angular state, no re-render) and is skipped when the person asks for less motion.
   */
  private trackPointer(): void {
    const panel = this.host.nativeElement.querySelector<HTMLElement>('.auth-showcase');
    if (!panel || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    let frame = 0;
    const move = (event: PointerEvent): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = panel.getBoundingClientRect();
        panel.style.setProperty('--mx', `${event.clientX - box.left}px`);
        panel.style.setProperty('--my', `${event.clientY - box.top}px`);
        panel.querySelectorAll<HTMLElement>('.auth-feature').forEach(card => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--fx', `${event.clientX - rect.left}px`);
          card.style.setProperty('--fy', `${event.clientY - rect.top}px`);
        });
      });
    };
    const leave = (): void => {
      cancelAnimationFrame(frame);
      panel.style.removeProperty('--mx');
      panel.style.removeProperty('--my');
    };
    this.zone.runOutsideAngular(() => {
      panel.addEventListener('pointermove', move, { passive: true });
      panel.addEventListener('pointerleave', leave);
    });
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(frame);
      panel.removeEventListener('pointermove', move);
      panel.removeEventListener('pointerleave', leave);
    });
  }
}
