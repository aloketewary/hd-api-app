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
