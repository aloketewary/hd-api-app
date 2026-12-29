import { ChangeDetectionStrategy, Component } from '@angular/core';
import { UI } from '../../core/ui';

/**
 * Shown when the app cannot reach Supabase to look a workspace up.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-status-error',
  imports: [...UI],
  template: `
    <main class="status">
      <h1>Something went wrong</h1>
      <p>HardwareDash could not load this page. Check your connection and try again.</p>
      <p-button label="Try again" (onClick)="retry()" />
    </main>
  `,
  styles: `
    .status {
      min-height: 100dvh;
      display: grid;
      place-content: center;
      justify-items: start;
      gap: 0.75rem;
      padding: 1.5rem;
      max-width: 28rem;
      margin: 0 auto;
    }
    h1 { margin: 0; font-size: 1.5rem; font-weight: 500; }
    p { margin: 0; }
  `
})
export class StatusErrorComponent {
  retry(): void {
    window.location.assign('/');
  }
}
