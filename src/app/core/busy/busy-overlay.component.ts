import { Component, ElementRef, HostListener, effect, inject, viewChild } from '@angular/core';
import { ProgressSpinnerModule } from '@openng/optimus-ui/progressspinner';
import { Busy } from './busy.service';

/**
 * Full-screen blocker with a spinner. It sits above dialogs, takes keyboard focus while work runs
 * and asks the browser to confirm before the tab is closed or reloaded.
 */
@Component({
  selector: 'app-busy-overlay',
  imports: [ProgressSpinnerModule],
  template: `
    @if (busy.message(); as message) {
      <div #overlay class="overlay" role="alertdialog" aria-modal="true" aria-live="assertive" aria-busy="true"
        aria-labelledby="busy-title" aria-describedby="busy-hint" tabindex="-1"
        (keydown.tab)="$event.preventDefault()">
        <div class="card">
          <p-progress-spinner styleClass="spinner" strokeWidth="4" ariaLabel="Working" />
          <p id="busy-title" class="title">{{ message }}</p>
          <p id="busy-hint" class="hint">Please wait. Do not close or reload this page.</p>
        </div>
      </div>
    }
  `,
  styles: `
    .overlay {
      position: fixed;
      inset: 0;
      z-index: 1500;
      display: grid;
      place-items: center;
      padding: 1rem;
      background: rgb(15 23 42 / 0.55);
      cursor: progress;
      outline: none;
    }
    .card {
      display: grid;
      justify-items: center;
      gap: 0.5rem;
      max-width: 22rem;
      border: 1px solid var(--p-content-border-color, #d4d4d8);
      border-radius: 10px;
      padding: 1.5rem 2rem;
      background: var(--p-content-background, #fff);
      color: var(--p-text-color, #18181b);
      text-align: center;
    }
    :host ::ng-deep .spinner {
      width: 2.5rem;
      height: 2.5rem;
    }
    .title {
      margin: 0.25rem 0 0;
      font-weight: 600;
    }
    .hint {
      margin: 0;
      font-size: 0.875rem;
      color: var(--p-text-muted-color, #52525b);
    }
  `
})
export class BusyOverlayComponent {
  protected readonly busy = inject(Busy);
  private readonly overlay = viewChild<ElementRef<HTMLElement>>('overlay');

  constructor() {
    // Move focus off the page behind, so Enter and Space cannot press its buttons.
    effect(() => this.overlay()?.nativeElement.focus());
  }

  @HostListener('window:beforeunload', ['$event'])
  protected confirmLeave(event: BeforeUnloadEvent): void {
    if (this.busy.active()) {
      event.preventDefault();
    }
  }
}
