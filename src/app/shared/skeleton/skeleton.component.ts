import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Placeholder shown while data loads. The shape hints at what will appear: a table, a list of two-line items or a
 * chart. The blocks are hidden from screen readers; one polite status line says what is loading.
 * Shimmer is off when the person asks for reduced motion.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-skeleton',
  template: `
    <div class="sk" [class]="'sk sk-' + kind()" role="status" aria-live="polite">
      <span class="sr-only">{{ label() }}</span>
      @switch (kind()) {
        @case ('table') {
          <div class="sk-row sk-head" aria-hidden="true">
            @for (col of columnList(); track col) { <span class="sk-cell" [style.flex-grow]="grow(col)"><span class="sk-bar" style="inline-size: 40%"></span></span> }
          </div>
          @for (row of rowList(); track row) {
            <div class="sk-row" aria-hidden="true">
              @for (col of columnList(); track col) { <span class="sk-cell" [style.flex-grow]="grow(col)"><span class="sk-bar" [style.inline-size.%]="width(row, col)"></span></span> }
            </div>
          }
        }
        @case ('gauge') {
          <div class="sk-gauge" aria-hidden="true"><span class="sk-bar"></span></div>
        }
        @case ('chart') {
          <div class="sk-bars" aria-hidden="true">
            @for (bar of bars; track $index) { <span class="sk-bar sk-col" [style.block-size.%]="bar"></span> }
          </div>
        }
        @default {
          @for (row of rowList(); track row) {
            <div class="sk-item" aria-hidden="true">
              <span class="sk-bar sk-icon"></span>
              <span class="sk-text">
                <span class="sk-bar" [style.inline-size.%]="55 + ((row * 17) % 30)"></span>
                <span class="sk-bar sk-sub" [style.inline-size.%]="30 + ((row * 23) % 30)"></span>
              </span>
            </div>
          }
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .sr-only {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .sk-bar {
      display: block;
      block-size: 0.75rem;
      border-radius: 4px;
      background-color: color-mix(in srgb, var(--platform-muted) 14%, var(--platform-card));
    }
    @media (prefers-reduced-motion: no-preference) {
      .sk-bar {
        background-image: linear-gradient(90deg, transparent 25%, color-mix(in srgb, var(--platform-card) 55%, transparent) 50%, transparent 75%);
        background-size: 200% 100%;
        animation: sk-shimmer 1.4s linear infinite;
      }
    }
    @keyframes sk-shimmer {
      from {
        background-position: 200% 0;
      }
      to {
        background-position: -200% 0;
      }
    }
    .sk-row {
      display: flex;
      align-items: center;
      gap: 1.25rem;
      padding: 0.875rem 0.75rem;
      border-block-end: 1px solid var(--platform-border);
    }
    .sk-row:last-child {
      border-block-end: 0;
    }
    .sk-cell {
      flex: 1 1 0;
      min-inline-size: 0;
    }
    .sk-head {
      background: var(--platform-hover);
      padding-block: 0.625rem;
    }
    .sk-head .sk-bar {
      block-size: 0.5rem;
      background-color: color-mix(in srgb, var(--platform-muted) 35%, transparent);
    }
    .sk-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.625rem 0;
    }
    .sk-icon {
      flex: none;
      inline-size: 2rem;
      block-size: 2rem;
      border-radius: 6px;
    }
    .sk-text {
      display: grid;
      flex: 1;
      gap: 0.4375rem;
    }
    .sk-sub {
      block-size: 0.5rem;
    }
    .sk-gauge {
      display: grid;
      place-items: end center;
      block-size: 9rem;
    }
    .sk-gauge .sk-bar {
      inline-size: 14rem;
      max-inline-size: 100%;
      block-size: 7rem;
      border-radius: 7rem 7rem 0 0;
      -webkit-mask: radial-gradient(circle at 50% 100%, transparent 58%, #000 59%);
      mask: radial-gradient(circle at 50% 100%, transparent 58%, #000 59%);
    }
    .sk-bars {
      display: flex;
      align-items: flex-end;
      gap: 0.5rem;
      block-size: 11rem;
      padding-block-start: 0.5rem;
    }
    .sk-col {
      flex: 1 1 0;
      block-size: 50%;
      border-radius: 4px 4px 0 0;
    }
  `
})
export class SkeletonComponent {
  readonly kind = input<'table' | 'lines' | 'chart' | 'gauge'>('lines');
  readonly rows = input(5);
  readonly columns = input(5);
  /** Read out by screen readers while the blocks are shown. */
  readonly label = input('Loading.');
  readonly rowList = computed(() => Array.from({ length: this.rows() }, (_, index) => index));
  readonly columnList = computed(() => Array.from({ length: this.columns() }, (_, index) => index));
  readonly bars = [40, 62, 48, 75, 58, 88, 66, 52, 80, 70, 92, 60];

  /** The first column is wider, as a name column usually is. */
  grow(column: number): number {
    return column === 0 ? 2 : 1;
  }

  /** Varies the length of the bars so rows do not look stamped. */
  width(row: number, column: number): number {
    return 45 + ((row * 31 + column * 19) % 50);
  }
}
