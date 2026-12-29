import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Params, RouterLink } from '@angular/router';
import { UI } from '../../../../core/ui';

export interface KpiCard {
  label: string;
  /** Already formatted. Ignored while loading or after an error. */
  value: string;
  hint: string;
  icon: string;
  state: 'loading' | 'ready' | 'error';
  tone?: 'bad' | 'warn';
  /** Router link, already built for the workspace. */
  link?: string;
  query?: Params;
}

/** One headline number: label, value, a line of context and an icon. A card with a link opens the page behind the number. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-kpi-card',
  imports: [NgTemplateOutlet, RouterLink, ...UI],
  template: `
    @let c = card();
    @if (c.link) {
      <a class="metric" [class.is-bad]="c.tone === 'bad'" [class.is-warn]="c.tone === 'warn'" [routerLink]="c.link" [queryParams]="c.query">
        <ng-container *ngTemplateOutlet="body" />
      </a>
    } @else {
      <div class="metric"><ng-container *ngTemplateOutlet="body" /></div>
    }
    <ng-template #body>
      <dl>
        <dt>{{ c.label }}</dt>
        <dd [attr.aria-busy]="c.state === 'loading'">
          @switch (c.state) {
            @case ('ready') { {{ c.value }} }
            @case ('error') { <span class="muted">Unavailable</span> }
            @default { <span class="skeleton" aria-hidden="true"></span><span class="sr-only">Loading</span> }
          }
        </dd>
      </dl>
      <span class="icon" aria-hidden="true"><svg [pIcon]="c.icon"></svg></span>
      <span class="hint">{{ c.state === 'error' ? 'Reload to try again.' : c.hint }}</span>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      block-size: 100%;
    }
    .metric {
      position: relative;
      display: grid;
      align-content: start;
      gap: 0.625rem;
      block-size: 100%;
      padding: 1.125rem;
      border: 1px solid var(--platform-border);
      border-radius: 14px;
      background: var(--platform-card);
      color: inherit;
      text-decoration: none;
      box-shadow: 0 1px 2px light-dark(rgb(24 33 43 / 4%), rgb(0 0 0 / 20%));
    }
    a.metric:hover {
      border-color: color-mix(in srgb, var(--p-primary-color) 30%, var(--platform-border));
      background: var(--platform-hover);
    }
    a.metric:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    dl {
      display: grid;
      gap: 0.25rem;
      margin: 0;
      padding-inline-end: 2.75rem;
    }
    dt {
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0;
      font-family: inherit;
      font-size: 1.75rem;
      font-weight: 680;
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
    }
    .metric.is-bad dd {
      color: var(--platform-tone-bad);
    }
    .metric.is-warn dd {
      color: var(--platform-tone-warn);
    }
    .icon {
      position: absolute;
      inset-block-start: 0.875rem;
      inset-inline-end: 0.875rem;
      display: grid;
      place-items: center;
      inline-size: 2.25rem;
      block-size: 2.25rem;
      border-radius: 10px;
      background: var(--platform-hover);
      color: var(--platform-accent);
      svg {
        inline-size: 1.125rem;
        block-size: 1.125rem;
      }
    }
    .hint {
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
    .muted {
      font-size: 1rem;
      font-weight: 500;
      color: var(--p-text-muted-color);
    }
    .skeleton {
      display: block;
      inline-size: 4.5rem;
      block-size: 1.5rem;
      border-radius: 6px;
      background: var(--platform-hover);
      @media (prefers-reduced-motion: no-preference) {
        animation: pulse 1.4s ease-in-out infinite;
      }
    }
    @keyframes pulse {
      50% {
        opacity: 0.45;
      }
    }
    .sr-only {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `
})
export class KpiCardComponent {
  readonly card = input.required<KpiCard>();
}
