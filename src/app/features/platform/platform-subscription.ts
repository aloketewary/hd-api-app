import { todayInput } from '../../core/validators';
import { PlatformSubscription, SubscriptionStatus } from './platform.service';

export type Tone = 'neutral' | 'good' | 'warn' | 'bad';

export interface SubscriptionBadge {
  label: string;
  tone: Tone;
}

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  canceled: 'Canceled'
};

const DAY = 24 * 60 * 60 * 1000;

/**
 * What the platform admin should read at a glance. A trial whose end date has passed is shown as expired,
 * even though the stored status is still "trialing": nothing flips it automatically.
 */
export function subscriptionBadge(sub: Pick<PlatformSubscription, 'status' | 'trialEndsAt'>, now = new Date()): SubscriptionBadge {
  switch (sub.status) {
    case 'active':
      return { label: 'Active', tone: 'good' };
    case 'past_due':
      return { label: 'Past due', tone: 'bad' };
    case 'canceled':
      return { label: 'Canceled', tone: 'neutral' };
    default: {
      const end = sub.trialEndsAt ? Date.parse(sub.trialEndsAt) : NaN;
      if (Number.isNaN(end)) {
        return { label: 'Trial', tone: 'warn' };
      }
      if (end < now.getTime()) {
        return { label: 'Trial expired', tone: 'bad' };
      }
      const days = Math.ceil((end - now.getTime()) / DAY);
      return { label: days === 1 ? 'Trial, 1 day left' : `Trial, ${days} days left`, tone: 'warn' };
    }
  }
}

export interface SubscriptionUsage {
  text: string;
  over: boolean;
}

/** "3 / 25", or "3 / unlimited". Over is true when the workspace has more people than the plan allows. */
export function subscriptionUsage(sub: Pick<PlatformSubscription, 'userCount' | 'maxUsers'>): SubscriptionUsage {
  if (sub.maxUsers === null) {
    return { text: `${sub.userCount} / unlimited`, over: false };
  }
  return { text: `${sub.userCount} / ${sub.maxUsers}`, over: sub.userCount > sub.maxUsers };
}

export interface SubscriptionTotals {
  trialing: number;
  active: number;
  pastDue: number;
  canceled: number;
  overLimit: number;
}

export function summarizeSubscriptions(subs: readonly PlatformSubscription[]): SubscriptionTotals {
  const totals: SubscriptionTotals = { trialing: 0, active: 0, pastDue: 0, canceled: 0, overLimit: 0 };
  for (const sub of subs) {
    if (sub.status === 'trialing') totals.trialing++;
    else if (sub.status === 'active') totals.active++;
    else if (sub.status === 'past_due') totals.pastDue++;
    else totals.canceled++;
    if (subscriptionUsage(sub).over) totals.overLimit++;
  }
  return totals;
}

export type SubscriptionFilter = 'all' | SubscriptionStatus;

/** Case-insensitive match on workspace name, address and plan name, then the status filter. */
export function filterSubscriptions(subs: readonly PlatformSubscription[], query: string, status: SubscriptionFilter): PlatformSubscription[] {
  const needle = query.trim().toLowerCase();
  return subs.filter(sub => {
    if (status !== 'all' && sub.status !== status) {
      return false;
    }
    return !needle || [sub.name, sub.slug, sub.planName].some(value => value.toLowerCase().includes(needle));
  });
}

/** The value of an <input type="date"> for a stored timestamp. Empty when there is none. */
export function toDateInput(value: string | null): string {
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? '' : new Date(time).toISOString().slice(0, 10);
}

/** A date from an <input type="date"> stored as the end of that day (UTC). Null when empty or not a date. */
export function fromDateInput(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T23:59:59.000Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** The dates and status as typed in the subscription dialog (`yyyy-mm-dd`, empty when blank). */
export interface SubscriptionDates {
  status: SubscriptionStatus;
  trialEndsAt: string;
  currentPeriodEnd: string;
}

export type SubscriptionDateProblems = Partial<Record<'trialEndsAt' | 'currentPeriodEnd', string>>;

const EARLIEST_DATE = '2020-01-01';
const LATEST_DATE = '2100-12-31';

/**
 * What is wrong with the dates for the chosen status, one sentence per field. `initial` is what the dialog opened with:
 * a date that was left alone is not checked against today, so a note on an old expired trial can still be saved.
 * - Every date set must fall between 2020 and 2100.
 * - A trial needs an end date. A new or changed end date cannot be in the past.
 * - An active workspace cannot get a "paid until" date that is already past.
 * - "Paid until" cannot be before the trial end (a canceled workspace is not checked).
 */
export function subscriptionDateProblems(
  value: SubscriptionDates,
  initial: SubscriptionDates | null,
  today: string = todayInput()
): SubscriptionDateProblems {
  const problems: SubscriptionDateProblems = {};
  for (const field of ['trialEndsAt', 'currentPeriodEnd'] as const) {
    const date = value[field];
    if (date && (date < EARLIEST_DATE || date > LATEST_DATE)) {
      problems[field] = 'Choose a date between 2020 and 2100.';
    }
  }
  const trialChanged = !initial || initial.trialEndsAt !== value.trialEndsAt || initial.status !== 'trialing';
  if (!problems.trialEndsAt && value.status === 'trialing') {
    if (!value.trialEndsAt) {
      problems.trialEndsAt = 'Set the date the trial ends.';
    } else if (trialChanged && value.trialEndsAt < today) {
      problems.trialEndsAt = 'The trial end cannot be in the past.';
    }
  }
  const periodChanged = !initial || initial.currentPeriodEnd !== value.currentPeriodEnd || initial.status !== 'active';
  if (!problems.currentPeriodEnd && value.status === 'active' && value.currentPeriodEnd && periodChanged && value.currentPeriodEnd < today) {
    problems.currentPeriodEnd = 'An active workspace cannot be paid until a date in the past.';
  }
  if (!problems.currentPeriodEnd && value.status !== 'canceled' && value.trialEndsAt && value.currentPeriodEnd && value.currentPeriodEnd < value.trialEndsAt) {
    problems.currentPeriodEnd = 'Paid until cannot be before the trial end.';
  }
  return problems;
}
