import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, inject, input, viewChild } from '@angular/core';
import { SalesPoint } from '../../../../core/dashboard/dashboard.service';
import { resolveColor } from './chart-colors';
import { loadEcharts } from './echarts-lazy';
import { formatAmount, longDay, shortDay } from './format';

type EchartsCore = Awaited<ReturnType<typeof loadEcharts>>;
type Chart = ReturnType<EchartsCore['init']>;

/** Sales per day. Drawn on a canvas, with a hidden table for screen readers. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-sales-chart',
  template: `
    <figure [attr.aria-label]="'Sales over the last ' + points().length + ' days'">
      <div #canvas class="canvas" aria-hidden="true"></div>
      <table class="sr-only">
        <caption>Sales per day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Sales</th><th scope="col">Bills</th></tr></thead>
        <tbody>
          @for (point of points(); track point.day) {
            <tr><th scope="row">{{ label(point.day) }}</th><td>{{ amount(point.sales) }}</td><td>{{ point.bills }}</td></tr>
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
      grid-template-columns: minmax(0, 1fr);
      margin: 0;
    }
    .canvas {
      min-inline-size: 0;
      inline-size: 100%;
      block-size: 15rem;
      overflow: hidden;
    }
    .sr-only {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    @media (max-width: 479.98px) {
      .canvas {
        block-size: 12rem;
      }
    }
  `
})
export class SalesChartComponent implements OnDestroy {
  readonly points = input.required<readonly SalesPoint[]>();
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private chart: Chart | null = null;
  private resize: ResizeObserver | null = null;
  private themeWatch: MutationObserver | null = null;
  private destroyed = false;
  readonly label = longDay;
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

  private async draw(points: readonly SalesPoint[]): Promise<void> {
    const echarts = await loadEcharts();
    if (this.destroyed) {
      return;
    }
    const element = this.canvas().nativeElement;
    if (!this.chart) {
      this.chart = echarts.init(element);
      this.resize = new ResizeObserver(() => this.chart?.resize());
      this.resize.observe(element);
      this.themeWatch = new MutationObserver(() => void this.draw(this.points()));
      this.themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    const color = (expression: string) => resolveColor(this.host.nativeElement, expression);
    const text = color('var(--p-text-muted-color, #71717a)');
    const line = color('var(--platform-border)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.chart.setOption(
      {
        animation: !reduced,
        grid: { left: 8, right: 8, top: 8, bottom: 4, containLabel: true },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: color('var(--platform-card)'),
          borderColor: line,
          textStyle: { color: color('var(--p-text-color, #18181b)') },
          formatter: (params: unknown) => {
            const rows = params as { dataIndex: number }[];
            const point = points[rows[0].dataIndex];
            return `${longDay(point.day)}<br>Sales: ${formatAmount(point.sales)}<br>Bills: ${point.bills}`;
          }
        },
        xAxis: {
          type: 'category',
          data: points.map(point => shortDay(point.day)),
          axisLine: { lineStyle: { color: line } },
          axisTick: { show: false },
          axisLabel: { color: text, hideOverlap: true }
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: line, type: 'dashed' } },
          axisLabel: { color: text, formatter: (value: number) => formatAmount(value) }
        },
        series: [
          {
            name: 'Sales',
            type: 'bar',
            data: points.map(point => point.sales),
            itemStyle: { color: color('var(--platform-accent)'), borderRadius: [4, 4, 0, 0] },
            barMaxWidth: 22
          }
        ]
      },
      true
    );
  }
}
