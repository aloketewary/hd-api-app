import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Segment, donutArcs } from '../platform-insights';

/** Ring chart. The legend beside it should repeat the numbers as text, so the chart itself is an image. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-donut',
  template: `
    <figure class="donut">
      <svg viewBox="0 0 120 120" role="img" [attr.aria-label]="label()">
        <circle class="track" cx="60" cy="60" [attr.r]="radius" fill="none" stroke-width="14" />
        @for (arc of arcs(); track arc.key) {
          @if (arc.length > 0) {
            <circle [class]="'arc is-' + arc.tone" cx="60" cy="60" [attr.r]="radius" fill="none" stroke-width="14"
              [attr.stroke-dasharray]="arc.dash" [attr.stroke-dashoffset]="arc.offset" transform="rotate(-90 60 60)" />
          }
        }
      </svg>
      <figcaption class="center">
        <span class="total">{{ total() }}</span>
        <span class="caption">{{ caption() }}</span>
      </figcaption>
    </figure>
  `,
  styles: `
    :host {
      display: block;
    }
    .donut {
      position: relative;
      inline-size: 9.5rem;
      margin: 0;
    }
    svg {
      display: block;
      inline-size: 100%;
    }
    .track {
      stroke: var(--platform-border);
    }
    .arc {
      stroke: var(--platform-tone-neutral);
      &.is-good { stroke: var(--platform-tone-good); }
      &.is-warn { stroke: var(--platform-tone-warn); }
      &.is-bad { stroke: var(--platform-tone-bad); }
    }
    .center {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      text-align: center;
    }
    .total {
      font-family: Raleway, Roboto, sans-serif;
      font-size: 1.75rem;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .caption {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
  `
})
export class DonutComponent {
  readonly segments = input<readonly Segment[]>([]);
  readonly caption = input('Total');
  readonly radius = 48;
  readonly total = computed(() => this.segments().reduce((sum, segment) => sum + segment.value, 0));
  readonly label = computed(() =>
    `${this.caption()} ${this.total()}: ` + this.segments().map(segment => `${segment.label} ${segment.value}`).join(', ')
  );
  readonly arcs = computed(() => {
    const circumference = 2 * Math.PI * this.radius;
    const arcs = donutArcs(this.segments().map(segment => segment.value));
    return this.segments().map((segment, index) => {
      // A small gap between arcs, except when one arc fills the ring.
      const gap = arcs.filter(arc => arc.length > 0).length > 1 ? 2 : 0;
      const length = Math.max(0, arcs[index].length * circumference - gap);
      return {
        key: segment.key,
        tone: segment.tone,
        length: arcs[index].length,
        dash: `${length} ${circumference - length}`,
        offset: -arcs[index].start * circumference
      };
    });
  });
}
