/**
 * Loads ECharts with only the pieces the dashboard uses (see echarts-setup.ts), and only when a chart is first drawn,
 * so the chart code stays out of the first bundle.
 */
export const loadEcharts = () => import('./echarts-setup');
