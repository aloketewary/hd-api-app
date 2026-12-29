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
      --edge: var(--p-primary-color);
      position: relative;
      display: grid;
      align-content: start;
      gap: 0.375rem;
      block-size: 100%;
      padding: 0.875rem 1rem;
      overflow: hidden;
      border: 1px solid var(--platform-border);
      border-radius: var(--platform-radius-md);
      background: var(--platform-card);
      color: inherit;
      text-decoration: none;
      box-shadow: var(--platform-shadow-card);
      transition: border-color 120ms ease, box-shadow 120ms ease;
      /* Hairline of light along the top edge, in the brand color or the tone of the card. */
      &::before {
        content: '';
        position: absolute;
        inset: 0 0 auto;
        block-size: 1px;
        background: linear-gradient(90deg, var(--edge), transparent 70%);
        opacity: 0.7;
      }
    }
    .metric.is-bad {
      --edge: var(--platform-tone-bad);
    }
    .metric.is-warn {
      --edge: var(--platform-tone-warn);
    }
    a.metric:hover {
      border-color: color-mix(in srgb, var(--edge) 45%, var(--platform-border));
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--edge) 16%, transparent), 0 10px 28px -14px color-mix(in srgb, var(--edge) 60%, transparent);
    }
    a.metric:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    dl {
      display: grid;
      gap: 0.125rem;
      margin: 0;
      padding-inline-end: 2rem;
    }
    dt {
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--platform-muted);
    }
    dd {
      margin: 0;
      font-family: inherit;
      font-size: 1.5rem;
      font-weight: 650;
      line-height: 1.2;
      letter-spacing: -0.03em;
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
      inset-block-start: 0.75rem;
      inset-inline-end: 0.75rem;
      display: grid;
      place-items: center;
      inline-size: 1.75rem;
      block-size: 1.75rem;
      border-radius: var(--platform-radius-sm);
      background: color-mix(in srgb, var(--p-primary-color) 12%, var(--platform-card));
      color: var(--platform-accent);
      svg {
        inline-size: 0.9375rem;
        block-size: 0.9375rem;
      }
    }
    .hint {
      font-size: 0.75rem;
      line-height: 1.4;
      color: var(--platform-muted);
    }
    .muted {
      font-size: 0.875rem;
      font-weight: 500;
      color: var(--p-text-muted-color);
    }
    .skeleton {
      display: block;
      inline-size: 4rem;
      block-size: 1.25rem;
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
    @media (prefers-reduced-motion: reduce) {
      .metric {
        transition: none;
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
