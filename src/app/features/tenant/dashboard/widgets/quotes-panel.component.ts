import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QuotesSummary } from '../../quotes/quotes.service';
import { UI } from '../../../../core/ui';
import { formatMoneyCompact } from './format';

/** Quotations waiting for approval and approved ones not yet billed, each linking to that list. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-quotes-panel',
  imports: [RouterLink, ...UI],
  template: `
    @let s = summary();
    @if (s.pendingCount === 0 && s.approvedCount === 0) {
      <p class="empty">No quotations are waiting.</p>
    } @else {
      <ul>
        <li>
          <a [class.is-warn]="s.pendingCount > 0" [routerLink]="listLink()" [queryParams]="{ status: 'pending' }">
            <span class="icon" aria-hidden="true"><svg pIcon="clock"></svg></span>
            <span class="text">
              <span class="title">Waiting for approval</span>
              <span class="detail">{{ s.pendingCount }} {{ s.pendingCount === 1 ? 'quotation' : 'quotations' }}, {{ value(s.pendingValue) }}</span>
            </span>
            <svg class="go" pIcon="chevron-right" aria-hidden="true"></svg>
          </a>
        </li>
        <li>
          <a [routerLink]="listLink()" [queryParams]="{ status: 'approved' }">
            <span class="icon" aria-hidden="true"><svg pIcon="check-circle"></svg></span>
            <span class="text">
              <span class="title">Approved, ready to bill</span>
              <span class="detail">{{ s.approvedCount }} {{ s.approvedCount === 1 ? 'quotation' : 'quotations' }}, {{ value(s.approvedValue) }}</span>
            </span>
            <svg class="go" pIcon="chevron-right" aria-hidden="true"></svg>
          </a>
        </li>
      </ul>
    }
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
    .empty {
      margin: 0;
      color: var(--platform-muted);
    }
    @media (prefers-reduced-motion: reduce) {
      a {
        transition: none;
      }
    }
  `
})
export class QuotesPanelComponent {
  readonly summary = input.required<QuotesSummary>();
  readonly listLink = input.required<string>();
  readonly value = formatMoneyCompact;
}
