import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PIcon } from '@primeicons/angular/p-icon';
/**
 * Empty or "not found" panel: an icon tile, a title, an optional hint and optional actions.
 * Put buttons inside the tag and they show under the text.
 * `compact` is for a small empty spot inside a section, `tone="warn"` for a missing or blocked record.
 * The tile uses the primary color, so it follows each workspace's brand color.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-empty-state',
  imports: [PIcon],
  host: { '[class.is-compact]': 'compact()', '[class.is-warn]': 'tone() === "warn"' },
  template: `
    <span class="es-icon" aria-hidden="true"><svg [pIcon]="icon()"></svg></span>
    <p class="es-title">{{ heading() }}</p>
    @if (hint(); as text) {
      <p class="es-hint">{{ text }}</p>
    }
    <div class="es-actions"><ng-content /></div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.375rem;
      padding: 2.5rem 1.25rem;
      text-align: center;
    }
    :host(.is-compact) {
      padding: 1rem 0.75rem;
      gap: 0.25rem;
    }
    .es-icon {
      display: grid;
      place-items: center;
      inline-size: 3.5rem;
      block-size: 3.5rem;
      margin-block-end: 0.5rem;
      border-radius: 50%;
      color: var(--p-primary-color);
      background: color-mix(in srgb, var(--p-primary-color) 10%, transparent);
      box-shadow: 0 0 0 0.5rem color-mix(in srgb, var(--p-primary-color) 5%, transparent);
    }
    :host(.is-warn) .es-icon {
      color: var(--platform-tone-bad, #b3261e);
      background: color-mix(in srgb, var(--platform-tone-bad, #b3261e) 10%, transparent);
      box-shadow: 0 0 0 0.5rem color-mix(in srgb, var(--platform-tone-bad, #b3261e) 5%, transparent);
    }
    :host(.is-compact) .es-icon {
      inline-size: 2.5rem;
      block-size: 2.5rem;
      margin-block-end: 0.25rem;
      box-shadow: none;
    }
    svg {
      inline-size: 1.5rem;
      block-size: 1.5rem;
      fill: currentColor;
    }
    :host(.is-compact) svg {
      inline-size: 1.125rem;
      block-size: 1.125rem;
    }
    .es-title {
      margin: 0;
      font-size: 1.0625rem;
      font-weight: 600;
      color: var(--p-text-color);
    }
    :host(.is-compact) .es-title {
      font-size: 0.9375rem;
    }
    .es-hint {
      margin: 0;
      max-inline-size: 28rem;
      color: var(--p-text-muted-color);
      line-height: 1.5;
    }
    .es-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.5rem;
      margin-block-start: 0.75rem;
    }
    .es-actions:empty {
      display: none;
    }
  `,
})
export class EmptyStateComponent {
  readonly icon = input.required<string>();
  readonly heading = input.required<string>();
  readonly hint = input<string>();
  readonly compact = input(false);
  readonly tone = input<'neutral' | 'warn'>('neutral');
}
