import { targetProgress } from './target-progress';
describe('targetProgress', () => {
  it('measures sales against the target and the month so far', () => {
    const p = targetProgress(100_000, 71_300, 20, 30);
    expect(p.percent).toBeCloseTo(71.3, 5);
    expect(p.expectedPercent).toBeCloseTo(66.667, 3);
    expect(p.state).toBe('ahead');
    expect(p.paceGap).toBeCloseTo(71_300 - 66_666.67, 1);
    expect(p.remaining).toBe(28_700);
    expect(p.daysLeft).toBe(11);
    expect(p.perDayNeeded).toBeCloseTo(28_700 / 11, 5);
  });
  it('is behind when sales are under where the month should be', () => {
    const p = targetProgress(100_000, 20_000, 15, 30);
    expect(p.state).toBe('behind');
    expect(p.paceGap).toBe(-30_000);
  });
  it('is reached at or over the target, and needs nothing more', () => {
    const p = targetProgress(50_000, 60_000, 10, 31);
    expect(p.state).toBe('reached');
    expect(p.percent).toBe(120);
    expect(p.remaining).toBe(0);
    expect(p.perDayNeeded).toBe(0);
    expect(targetProgress(50_000, 50_000, 31, 31).state).toBe('reached');
  });
  it('counts today among the days left, so the last day is one day', () => {
    expect(targetProgress(100, 0, 30, 30).daysLeft).toBe(1);
    expect(targetProgress(100, 0, 1, 30).daysLeft).toBe(30);
  });
  it('keeps odd inputs in range', () => {
    expect(targetProgress(100, 10, 0, 30).daysLeft).toBe(30);
    expect(targetProgress(100, 10, 99, 30).daysLeft).toBe(1);
    expect(targetProgress(0, 10, 5, 30).percent).toBe(0);
  });
});
