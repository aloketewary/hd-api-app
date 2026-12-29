import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UI } from '../../../../core/ui';

/** Counts that need a person to act, each linking to the filtered stock list. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-attention-panel',
  imports: [RouterLink, ...UI],
  template: `
    <ul>
      <li>
        <a [class.is-bad]="out() > 0" [routerLink]="stockLink()" [queryParams]="{ status: 'out' }">
          <span class="icon" aria-hidden="true"><svg pIcon="ban"></svg></span>
          <span class="text">
            <span class="title">Out of stock</span>
            <span class="detail">{{ out() }} {{ out() === 1 ? 'item has' : 'items have' }} nothing left in at least one location</span>
          </span>
          <svg class="go" pIcon="chevron-right" aria-hidden="true"></svg>
        </a>
      </li>
      <li>
        <a [class.is-warn]="low() > 0" [routerLink]="stockLink()" [queryParams]="{ status: 'low' }">
          <span class="icon" aria-hidden="true"><svg pIcon="exclamation-triangle"></svg></span>
          <span class="text">
            <span class="title">Low stock</span>
            <span class="detail">{{ low() }} {{ low() === 1 ? 'item is' : 'items are' }} at or under the reorder level</span>
          </span>
          <svg class="go" pIcon="chevron-right" aria-hidden="true"></svg>
        </a>
      </li>
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      gap: 0.625rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    a {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      min-inline-size: 0;
      padding: 0.875rem;
      border: 1px solid var(--platform-border);
      border-radius: 12px;
      background: var(--platform-card);
      color: inherit;
      text-decoration: none;
      transition: border-color 140ms ease, background-color 140ms ease;
      &.is-bad {
        background: color-mix(in srgb, var(--platform-tone-bad) 9%, var(--platform-card));
      }
      &.is-warn {
        background: color-mix(in srgb, var(--platform-tone-warn) 10%, var(--platform-card));
      }
      &:hover {
        border-color: color-mix(in srgb, var(--p-primary-color) 30%, var(--platform-border));
        background: var(--platform-hover);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .icon {
      display: grid;
      flex: none;
      place-items: center;
      inline-size: 2.25rem;
      block-size: 2.25rem;
      border-radius: 10px;
      background: color-mix(in srgb, var(--p-primary-color) 9%, var(--platform-card));
      color: var(--p-primary-color);
      svg {
        inline-size: 1rem;
        block-size: 1rem;
      }
    }
    .is-bad .icon {
      color: var(--platform-tone-bad);
    }
    .is-warn .icon {
      color: var(--platform-tone-warn);
    }
    .text {
      display: grid;
      flex: 1;
      min-inline-size: 0;
      gap: 0.125rem;
    }
    .title {
      font-size: 0.875rem;
      font-weight: 620;
    }
    .detail {
      font-size: 0.8125rem;
      line-height: 1.4;
      color: var(--platform-muted);
    }
    .go {
      flex: none;
      inline-size: 0.875rem;
      block-size: 0.875rem;
      color: var(--platform-muted);
    }
    @media (prefers-reduced-motion: reduce) {
      a {
        transition: none;
      }
    }
  `
})
export class AttentionPanelComponent {
  readonly out = input.required<number>();
  readonly low = input.required<number>();
  readonly stockLink = input.required<string>();
}
