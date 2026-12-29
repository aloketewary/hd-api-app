import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, inject, input, viewChild } from '@angular/core';
import { MovementPoint } from '../../../../core/dashboard/dashboard.service';
import { loadEcharts } from './echarts-lazy';
import { formatAmount, longMonth, shortMonth } from './format';

type EchartsCore = Awaited<ReturnType<typeof loadEcharts>>;
type Chart = ReturnType<EchartsCore['init']>;

/** Stock coming in and going out per month, valued at selling price. Drawn on a canvas, with a hidden table for screen readers. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-movement-chart',
  template: `
    <figure [attr.aria-label]="'Stock movement over the last ' + points().length + ' months'">
      <div class="legend" aria-hidden="true">
        <span class="key key-in">Stock in</span>
        <span class="key key-out">Stock out</span>
      </div>
      <div #canvas class="canvas" aria-hidden="true"></div>
      <table class="sr-only">
        <caption>Stock in and out per month, at selling price</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Stock in</th><th scope="col">Stock out</th></tr></thead>
        <tbody>
          @for (point of points(); track point.month) {
            <tr><th scope="row">{{ label(point.month) }}</th><td>{{ amount(point.stockIn) }}</td><td>{{ amount(point.stockOut) }}</td></tr>
          }
        </tbody>
      </table>
    </figure>
  `,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
    figure {
      display: grid;
      // minmax(0, 1fr): a plain auto column cannot shrink below the width ECharts last drew at, so the chart would
      // stay wide after the sidebar widens.
      grid-template-columns: minmax(0, 1fr);
      gap: 0.5rem;
      margin: 0;
    }
    .canvas {
      min-inline-size: 0;
      inline-size: 100%;
      block-size: 16rem;
      overflow: hidden;
    }
    .legend {
      display: flex;
      gap: 1rem;
      font-size: 0.8125rem;
      color: var(--platform-muted);
    }
    .key::before {
      content: '';
      display: inline-block;
      inline-size: 0.625rem;
      block-size: 0.625rem;
      margin-inline-end: 0.375rem;
      border-radius: 2px;
      background: var(--platform-tone-good);
    }
    .key-out::before {
      background: var(--platform-accent);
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
export class MovementChartComponent implements OnDestroy {
  readonly points = input.required<readonly MovementPoint[]>();
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private chart: Chart | null = null;
  private resize: ResizeObserver | null = null;
  private themeWatch: MutationObserver | null = null;
  private destroyed = false;
  readonly label = longMonth;
  readonly amount = formatAmount;

  constructor() {
    effect(() => {
      const points = this.points();
      void this.draw(points);
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.resize?.disconnect();
    this.themeWatch?.disconnect();
    this.chart?.dispose();
  }

  private async draw(points: readonly MovementPoint[]): Promise<void> {
    const echarts = await loadEcharts();
    if (this.destroyed) {
      return;
    }
    const element = this.canvas().nativeElement;
    if (!this.chart) {
      this.chart = echarts.init(element);
      this.resize = new ResizeObserver(() => this.chart?.resize());
      this.resize.observe(element);
      // Light and dark colours resolve at draw time, so a theme switch needs a redraw.
      this.themeWatch = new MutationObserver(() => void this.draw(this.points()));
      this.themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    const text = this.color('var(--p-text-muted-color, #71717a)');
    const line = this.color('var(--platform-border)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.chart.setOption(
      {
        animation: !reduced,
        grid: { left: 8, right: 8, top: 8, bottom: 4, containLabel: true },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: this.color('var(--platform-card)'),
          borderColor: line,
          textStyle: { color: this.color('var(--p-text-color, #18181b)') },
          formatter: (params: unknown) => {
            const rows = params as { dataIndex: number; seriesName: string; value: number; marker: string }[];
            const point = points[rows[0].dataIndex];
            return [longMonth(point.month), ...rows.map(row => `${row.marker} ${row.seriesName}: ${formatAmount(row.value)}`)].join('<br>');
          }
        },
        xAxis: {
          type: 'category',
          data: points.map(point => shortMonth(point.month)),
          axisLine: { lineStyle: { color: line } },
          axisTick: { show: false },
          axisLabel: { color: text }
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: line, type: 'dashed' } },
          axisLabel: { color: text, formatter: (value: number) => formatAmount(value) }
        },
        series: [
          { name: 'Stock in', type: 'bar', data: points.map(point => point.stockIn), itemStyle: { color: this.color('var(--platform-tone-good)'), borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 },
          { name: 'Stock out', type: 'bar', data: points.map(point => point.stockOut), itemStyle: { color: this.color('var(--platform-accent)'), borderRadius: [4, 4, 0, 0] }, barMaxWidth: 18 }
        ]
      },
      true
    );
  }

  /** Resolves a CSS colour expression, including light-dark(), to the rgb() value a canvas understands. */
  private color(expression: string): string {
    const probe = document.createElement('span');
    probe.style.color = expression;
    this.host.nativeElement.appendChild(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  }
}
