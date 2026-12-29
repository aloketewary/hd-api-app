import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Shown for any address the app does not know, including a workspace that does not exist or is suspended.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `
    <main class="not-found">
      <h1>Page not found</h1>
      <p>This address does not lead anywhere. Check the web address, or ask your shop owner for the right one.</p>
      <a routerLink="/">Go to the home page</a>
    </main>
  `,
  styles: `
    .not-found {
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
    a { color: inherit; }
  `
})
export class NotFoundComponent {}
