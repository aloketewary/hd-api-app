import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SalesTarget } from '../../../../core/dashboard/dashboard.service';
import { formatMoneyCompact } from './format';
import { targetProgress } from './target-progress';
const RADIUS = 80;
const CENTRE = 100;
/** A half-circle gauge of this month's sales against the monthly target, with a tick for where the month stands. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-target-gauge',
  imports: [RouterLink],
  template: `
    @if (progress(); as p) {
      <figure>
        <svg viewBox="0 0 200 112" role="img" [attr.aria-label]="summary()">
          <path class="track" pathLength="100" d="M 20 100 A 80 80 0 0 1 180 100" />
          <path class="fill" [class.is-reached]="p.state === 'reached'" [class.is-behind]="p.state === 'behind'" pathLength="100"
            [attr.stroke-dasharray]="fill() + ' 100'" d="M 20 100 A 80 80 0 0 1 180 100" />
          <line class="tick" [attr.x1]="tick().x1" [attr.y1]="tick().y1" [attr.x2]="tick().x2" [attr.y2]="tick().y2" />
        </svg>
        <figcaption>
          <span class="percent">{{ percentText() }}</span>
          <span class="of">of this month's target</span>
        </figcaption>
      </figure>
      <dl>
        <div><dt>Sold this month</dt><dd>{{ money(sales().salesMonth) }}</dd></div>
        <div><dt>Target</dt><dd>{{ money(target()) }}</dd></div>
      </dl>
      <p class="pace" [class.is-good]="p.state !== 'behind'" [class.is-warn]="p.state === 'behind'">
        @switch (p.state) {
          @case ('reached') { Target reached. }
          @case ('ahead') { {{ money(p.paceGap) }} ahead of pace. }
          @case ('behind') { {{ money(-p.paceGap) }} behind pace. }
        }
        @if (p.state !== 'reached') {
          <span class="need">{{ money(p.perDayNeeded) }} a day for the {{ p.daysLeft }} {{ p.daysLeft === 1 ? 'day' : 'days' }} left.</span>
        }
      </p>
    } @else {
      <p class="empty">No monthly sales target to show.</p>
      @if (settingsLink(); as link) {
        <a [routerLink]="link">Set a target in Billing settings</a>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.75rem;
    }
    figure {
      position: relative;
      display: grid;
      justify-items: center;
      margin: 0;
    }
    svg {
      inline-size: min(100%, 18rem);
      block-size: auto;
      overflow: visible;
    }
    path {
      fill: none;
      stroke-width: 14;
      stroke-linecap: round;
    }
    .track {
      stroke: var(--platform-hover);
    }
    .fill {
      stroke: var(--p-primary-color);
      transition: stroke-dasharray 0.6s ease;
      &.is-reached {
        stroke: var(--platform-tone-good);
      }
      &.is-behind {
        stroke: var(--platform-tone-warn);
      }
    }
    .tick {
      stroke: var(--p-text-color);
      stroke-width: 2.5;
      stroke-linecap: round;
    }
    figcaption {
      display: grid;
      justify-items: center;
      margin-block-start: -3rem;
    }
    .percent {
      font-family: inherit;
      font-size: 1.875rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      line-height: 1.1;
    }
    .of {
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
    dl {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      margin: 0;
      div {
        display: grid;
        gap: 0.125rem;
        &:last-child {
          text-align: end;
        }
      }
    }
    dt {
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
    dd {
      margin: 0;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .pace {
      margin: 0;
      padding: 0.625rem 0.75rem;
      border: 1px solid var(--platform-border);
      border-radius: 10px;
      background: var(--platform-hover);
      font-size: 0.875rem;
      &.is-good {
        color: var(--platform-tone-good);
      }
      &.is-warn {
        background: color-mix(in srgb, var(--platform-tone-warn) 10%, var(--platform-card));
        border-color: color-mix(in srgb, var(--platform-tone-warn) 20%, var(--platform-border));
        color: var(--platform-tone-warn);
      }
    }
    .need {
      color: var(--p-text-muted-color);
    }
    .empty {
      margin: 0;
      color: var(--p-text-muted-color);
    }
    a {
      color: var(--platform-accent);
      font-weight: 600;
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .fill {
        transition: none;
      }
    }
  `
})
export class TargetGaugeComponent {
  readonly sales = input.required<SalesTarget>();
  /** Where the "set a target" link goes. Leave out for people who cannot change settings. */
  readonly settingsLink = input<string | null>(null);
  readonly target = computed(() => this.sales().target ?? 0);
  readonly progress = computed(() => {
    const sales = this.sales();
    return sales.target && sales.target > 0 ? targetProgress(sales.target, sales.salesMonth, sales.dayOfMonth, sales.daysInMonth) : null;
  });
  /** Length of the filled arc, 0 to 100. */
  readonly fill = computed(() => Math.min(100, Math.max(0, this.progress()?.percent ?? 0)));
  readonly percentText = computed(() => `${(this.progress()?.percent ?? 0).toFixed(1)}%`);
  readonly tick = computed(() => {
    const angle = Math.PI * (1 - (this.progress()?.expectedPercent ?? 0) / 100);
    const point = (radius: number) => ({ x: CENTRE + radius * Math.cos(angle), y: CENTRE - radius * Math.sin(angle) });
    const inner = point(RADIUS - 13);
    const outer = point(RADIUS + 13);
    return { x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y };
  });
  readonly summary = computed(() => {
    const p = this.progress();
    return p ? `${this.percentText()} of the monthly target. ${this.money(this.sales().salesMonth)} sold of ${this.money(this.target())}.` : 'No monthly sales target.';
  });
  money(value: number): string {
    return formatMoneyCompact(value);
  }
}
