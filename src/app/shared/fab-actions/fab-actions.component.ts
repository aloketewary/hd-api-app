import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { PIcon } from '@primeicons/angular/p-icon';

/**
 * Floating action buttons in the bottom-right corner of a page. The filled button is the main action (create).
 * The optional outlined button above it is the secondary action (for example, import from Excel).
 * Place one per page, inside the page's `@if (canManage)` block so people without the permission see nothing.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-fab-actions',
  imports: [PIcon],
  template: `
    <div class="fab-stack bd-noprint">
      @if (secondaryLabel(); as label) {
        <button type="button" class="fab fab-secondary" (click)="secondary.emit()">
          <svg pIcon="upload" aria-hidden="true"></svg>
          <span>{{ label }}</span>
        </button>
      }
      <button type="button" class="fab fab-primary" (click)="primary.emit()">
        <svg pIcon="plus" aria-hidden="true"></svg>
        <span>{{ primaryLabel() }}</span>
      </button>
    </div>
  `,
  styles: `
    .fab-stack {
      position: fixed;
      inset-inline-end: calc(1rem + env(safe-area-inset-right));
      inset-block-end: calc(1rem + env(safe-area-inset-bottom));
      z-index: 40;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0.625rem;
      max-inline-size: calc(100vw - 2rem);
    }
    .fab {
      display: inline-flex;
      align-items: center;
      gap: 0.625rem;
      max-inline-size: 100%;
      border: 1px solid transparent;
      border-radius: 999px;
      font: inherit;
      font-size: 0.9375rem;
      font-weight: 650;
      white-space: nowrap;
      cursor: pointer;
      transition: transform 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
      span {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      svg {
        flex: none;
        inline-size: 1.125rem;
        block-size: 1.125rem;
      }
      &:hover {
        transform: translateY(-1px);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 3px;
      }
      &:active {
        transform: translateY(0) scale(0.98);
      }
    }
    .fab-primary {
      min-block-size: 3.5rem;
      padding-inline: 1.375rem;
      background: var(--p-primary-color);
      color: var(--p-primary-contrast-color, #1c1500);
      box-shadow: var(--platform-shadow-float, 0 12px 28px color-mix(in srgb, var(--p-primary-color) 24%, transparent));
      &:hover {
        background: var(--p-primary-600, var(--p-primary-color));
      }
    }
    .fab-secondary {
      min-block-size: 2.875rem;
      padding-inline: 1.125rem;
      border-color: var(--platform-border);
      background: var(--platform-card);
      color: var(--p-text-color);
      box-shadow: 0 8px 20px -12px rgb(15 23 42 / 40%);
      &:hover {
        background: var(--platform-hover);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .fab {
        transition: none;
      }
      .fab:hover,
      .fab:active {
        transform: none;
      }
    }
    @media print {
      .fab-stack {
        display: none;
      }
    }
  `
})
export class FabActionsComponent {
  readonly primaryLabel = input.required<string>();
  readonly secondaryLabel = input<string | null>(null);
  readonly primary = output<void>();
  readonly secondary = output<void>();
}
