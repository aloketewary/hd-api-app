/** How this month's sales stand against the monthly target. Pure, so the gauge only has to draw it. */
export interface TargetProgress {
  /** Sales as a percent of the target, not capped (123.4 means 23.4 percent over). */
  percent: number;
  /** Percent of the month gone, from the day of the month. */
  expectedPercent: number;
  state: 'reached' | 'ahead' | 'behind';
  /** Sales minus where sales should be by now to hit the target by month end. */
  paceGap: number;
  /** What is still needed, 0 once the target is reached. */
  remaining: number;
  /** Needed on each of the days left, today included. */
  perDayNeeded: number;
  daysLeft: number;
}
export function targetProgress(target: number, salesMonth: number, dayOfMonth: number, daysInMonth: number): TargetProgress {
  const days = Math.max(1, daysInMonth);
  const day = Math.min(Math.max(1, dayOfMonth), days);
  const expected = (target * day) / days;
  const remaining = Math.max(0, target - salesMonth);
  const daysLeft = days - day + 1;
  return {
    percent: target > 0 ? (salesMonth / target) * 100 : 0,
    expectedPercent: (day / days) * 100,
    state: remaining === 0 ? 'reached' : salesMonth >= expected ? 'ahead' : 'behind',
    paceGap: salesMonth - expected,
    remaining,
    perDayNeeded: remaining / daysLeft,
    daysLeft
  };
}
