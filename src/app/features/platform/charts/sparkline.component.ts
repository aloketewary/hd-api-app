import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { sparklinePath } from '../platform-insights';

/** A small line through a series. Decorative: the number it sits beside carries the meaning. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-sparkline',
  template: `
    <svg class="spark" [attr.viewBox]="'0 0 ' + width + ' ' + height" preserveAspectRatio="none" aria-hidden="true">
      @if (path(); as d) {
        <path [attr.d]="d" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
          stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      inline-size: 5rem;
      block-size: 1.75rem;
      color: var(--platform-accent);
    }
    .spark {
      display: block;
      inline-size: 100%;
      block-size: 100%;
      overflow: visible;
    }
  `
})
export class SparklineComponent {
  readonly values = input<readonly number[]>([]);
  readonly width = 80;
  readonly height = 28;
  readonly path = computed(() => (this.values().length > 1 ? sparklinePath(this.values(), this.width, this.height) : ''));
}
