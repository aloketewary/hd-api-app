import {
  filterSubscriptions,
  fromDateInput,
  subscriptionBadge,
  subscriptionDateProblems,
  subscriptionUsage,
  summarizeSubscriptions,
  toDateInput
} from './platform-subscription';
import { PlatformSubscription } from './platform.service';

function sub(overrides: Partial<PlatformSubscription>): PlatformSubscription {
  return {
    slug: 'acme',
    name: 'Acme Hardware',
    tenantStatus: 'active',
    planCode: 'trial',
    planName: 'Trial',
    maxUsers: 5,
    userCount: 2,
    status: 'trialing',
    trialEndsAt: null,
    currentPeriodEnd: null,
    notes: null,
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides
  };
}

describe('subscription helpers', () => {
  const now = new Date('2026-06-10T12:00:00Z');

  it('shows days left on a running trial', () => {
    expect(subscriptionBadge(sub({ trialEndsAt: '2026-06-15T12:00:00Z' }), now)).toEqual({ label: 'Trial, 5 days left', tone: 'warn' });
    expect(subscriptionBadge(sub({ trialEndsAt: '2026-06-10T18:00:00Z' }), now).label).toBe('Trial, 1 day left');
  });

  it('shows an ended trial as expired, and a trial without a date as a plain trial', () => {
    expect(subscriptionBadge(sub({ trialEndsAt: '2026-06-01T00:00:00Z' }), now)).toEqual({ label: 'Trial expired', tone: 'bad' });
    expect(subscriptionBadge(sub({ trialEndsAt: null }), now)).toEqual({ label: 'Trial', tone: 'warn' });
  });

  it('maps the other statuses', () => {
    expect(subscriptionBadge(sub({ status: 'active' }), now).tone).toBe('good');
    expect(subscriptionBadge(sub({ status: 'past_due' }), now).tone).toBe('bad');
    expect(subscriptionBadge(sub({ status: 'canceled' }), now).tone).toBe('neutral');
  });

  it('formats usage and flags going over the limit', () => {
    expect(subscriptionUsage({ userCount: 3, maxUsers: 5 })).toEqual({ text: '3 / 5', over: false });
    expect(subscriptionUsage({ userCount: 5, maxUsers: 5 }).over).toBeFalse();
    expect(subscriptionUsage({ userCount: 6, maxUsers: 5 }).over).toBeTrue();
    expect(subscriptionUsage({ userCount: 900, maxUsers: null })).toEqual({ text: '900 / unlimited', over: false });
  });

  it('counts each status and the workspaces over their limit', () => {
    const totals = summarizeSubscriptions([
      sub({ slug: 'a' }),
      sub({ slug: 'b', status: 'active', userCount: 9 }),
      sub({ slug: 'c', status: 'past_due' }),
      sub({ slug: 'd', status: 'canceled' }),
      sub({ slug: 'e', status: 'canceled' })
    ]);
    expect(totals).toEqual({ trialing: 1, active: 1, pastDue: 1, canceled: 2, overLimit: 1 });
  });

  it('filters by name, address and plan, then by status', () => {
    const list = [sub({ slug: 'acme' }), sub({ slug: 'bolt', name: 'Bolt', planName: 'Standard', status: 'active' })];
    expect(filterSubscriptions(list, ' STANDARD ', 'all').map(s => s.slug)).toEqual(['bolt']);
    expect(filterSubscriptions(list, 'acme', 'active')).toEqual([]);
    expect(filterSubscriptions(list, '', 'active').map(s => s.slug)).toEqual(['bolt']);
  });

  it('converts dates for the date input and back', () => {
    expect(toDateInput('2026-06-15T23:59:59.000Z')).toBe('2026-06-15');
    expect(toDateInput(null)).toBe('');
    expect(toDateInput('garbage')).toBe('');
    expect(fromDateInput('2026-06-15')).toBe('2026-06-15T23:59:59.000Z');
    expect(fromDateInput('')).toBeNull();
    expect(fromDateInput('15/06/2026')).toBeNull();
    expect(fromDateInput('2026-13-45')).toBeNull();
  });
});

describe('subscriptionDateProblems', () => {
  const today = '2027-06-15';
  const dates = (status: 'trialing' | 'active' | 'past_due' | 'canceled', trialEndsAt = '', currentPeriodEnd = '') => ({ status, trialEndsAt, currentPeriodEnd });

  it('accepts a trial that ends in the future', () => {
    expect(subscriptionDateProblems(dates('trialing', '2027-07-01'), null, today)).toEqual({});
    expect(subscriptionDateProblems(dates('trialing', today), null, today)).toEqual({});
  });
  it('needs an end date for a trial', () => {
    expect(subscriptionDateProblems(dates('trialing'), null, today)).toEqual({ trialEndsAt: 'Set the date the trial ends.' });
  });
  it('refuses a new trial end in the past', () => {
    expect(subscriptionDateProblems(dates('trialing', '2027-06-01'), null, today)).toEqual({ trialEndsAt: 'The trial end cannot be in the past.' });
  });
  it('lets an old expired trial be saved when its date is left alone', () => {
    const old = dates('trialing', '2027-06-01');
    expect(subscriptionDateProblems(old, old, today)).toEqual({});
  });
  it('checks the trial date again when the status changes to trialing or the date is edited', () => {
    expect(subscriptionDateProblems(dates('trialing', '2027-06-01'), dates('past_due', '2027-06-01'), today).trialEndsAt).toBe('The trial end cannot be in the past.');
    expect(subscriptionDateProblems(dates('trialing', '2027-06-02'), dates('trialing', '2027-06-01'), today).trialEndsAt).toBe('The trial end cannot be in the past.');
  });
  it('does not need a trial date for other statuses', () => {
    expect(subscriptionDateProblems(dates('active'), null, today)).toEqual({});
    expect(subscriptionDateProblems(dates('past_due'), null, today)).toEqual({});
    expect(subscriptionDateProblems(dates('canceled', '2020-02-01'), null, today)).toEqual({});
  });
  it('refuses an active workspace paid until a past date, but allows it when past due', () => {
    expect(subscriptionDateProblems(dates('active', '', '2027-06-01'), null, today)).toEqual({
      currentPeriodEnd: 'An active workspace cannot be paid until a date in the past.'
    });
    expect(subscriptionDateProblems(dates('past_due', '', '2027-06-01'), null, today)).toEqual({});
  });
  it('leaves an unchanged past paid-until date alone on an active workspace', () => {
    const same = dates('active', '', '2027-06-01');
    expect(subscriptionDateProblems(same, same, today)).toEqual({});
  });
  it('refuses paid-until before the trial end, except when canceled', () => {
    expect(subscriptionDateProblems(dates('active', '2027-08-01', '2027-07-01'), null, today).currentPeriodEnd).toBe('Paid until cannot be before the trial end.');
    expect(subscriptionDateProblems(dates('canceled', '2027-08-01', '2027-07-01'), null, today)).toEqual({});
  });
  it('refuses dates outside 2020 to 2100', () => {
    expect(subscriptionDateProblems(dates('canceled', '1999-01-01', '2101-01-01'), null, today)).toEqual({
      trialEndsAt: 'Choose a date between 2020 and 2100.',
      currentPeriodEnd: 'Choose a date between 2020 and 2100.'
    });
  });
});
