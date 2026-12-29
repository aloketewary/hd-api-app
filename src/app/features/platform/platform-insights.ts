import { subscriptionBadge, subscriptionUsage } from './platform-subscription';
import { PlatformAdmin, PlatformSubscription, PlatformTenant } from './platform.service';

const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function greeting(now: Date): string {
  const hour = now.getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** "alok.tewary@example.com" becomes "Alok". Empty when there is no usable address. */
export function firstName(email: string | null | undefined): string {
  const word = (email ?? '').split('@')[0].split(/[._\-+0-9]+/).find(Boolean) ?? '';
  return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : '';
}

export interface MonthBucket {
  key: string;
  label: string;
  /** Workspaces created in this month. */
  count: number;
  /** Workspaces that existed at the end of this month. */
  total: number;
}

/** The last `months` calendar months (UTC), oldest first, ending with the month of `now`. */
export function monthlyCreated(tenants: readonly PlatformTenant[], now: Date, months = 6): MonthBucket[] {
  const keyOf = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}`;
  const buckets: MonthBucket[] = [];
  for (let back = months - 1; back >= 0; back--) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    buckets.push({ key: keyOf(date.getUTCFullYear(), date.getUTCMonth()), label: MONTHS[date.getUTCMonth()], count: 0, total: 0 });
  }
  const first = buckets[0].key;
  let before = 0;
  for (const tenant of tenants) {
    const created = new Date(tenant.createdAt);
    if (Number.isNaN(created.getTime())) {
      continue;
    }
    const key = keyOf(created.getUTCFullYear(), created.getUTCMonth());
    const bucket = buckets.find(b => b.key === key);
    if (bucket) {
      bucket.count++;
    } else if (key < first) {
      before++;
    }
  }
  let running = before;
  for (const bucket of buckets) {
    running += bucket.count;
    bucket.total = running;
  }
  return buckets;
}

export type Severity = 'high' | 'medium' | 'low';

export interface AttentionItem {
  id: string;
  /** What the item is about: a workspace address or an admin id. Items with the same subject are shown together. */
  subject: string;
  severity: Severity;
  title: string;
  detail: string;
  url: string;
  queryParams?: Record<string, string>;
}

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

/**
 * Things a platform admin should look at, worst first: subscriptions past due or with an expired trial,
 * workspaces over their user limit or with a trial ending within 7 days, suspended workspaces, and invitations
 * to platform admins that were never accepted after 7 days.
 */
export function attentionItems(
  subs: readonly PlatformSubscription[],
  admins: readonly PlatformAdmin[],
  now: Date
): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const sub of subs) {
    const link = { url: '/platform/subscriptions', queryParams: { q: sub.slug } };
    const badge = subscriptionBadge(sub, now);
    if (sub.status === 'past_due') {
      items.push({ id: `due:${sub.slug}`, subject: sub.slug, severity: 'high', title: sub.name, detail: 'Payment is past due', ...link });
    } else if (sub.status === 'trialing' && badge.label === 'Trial expired') {
      items.push({ id: `expired:${sub.slug}`, subject: sub.slug, severity: 'high', title: sub.name, detail: 'Trial has ended', ...link });
    } else if (sub.status === 'trialing' && sub.trialEndsAt) {
      const left = Date.parse(sub.trialEndsAt) - now.getTime();
      if (left >= 0 && left <= 7 * DAY) {
        items.push({ id: `ending:${sub.slug}`, subject: sub.slug, severity: 'medium', title: sub.name, detail: badge.label, ...link });
      }
    }
    const usage = subscriptionUsage(sub);
    if (usage.over && sub.status !== 'canceled') {
      items.push({ id: `over:${sub.slug}`, subject: sub.slug, severity: 'medium', title: sub.name, detail: `Over the user limit (${usage.text})`, ...link });
    }
    if (sub.tenantStatus === 'suspended') {
      items.push({ id: `suspended:${sub.slug}`, subject: sub.slug, severity: 'low', title: sub.name, detail: 'Workspace is suspended', url: '/platform/workspaces', queryParams: { q: sub.slug } });
    }
  }
  for (const admin of admins) {
    const age = now.getTime() - Date.parse(admin.createdAt);
    if (!admin.lastSignInAt && age > 7 * DAY) {
      items.push({ id: `invite:${admin.userId}`, subject: admin.userId, severity: 'low', title: admin.email, detail: 'Invitation not accepted yet', url: '/platform/admins' });
    }
  }
  return items.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.title.localeCompare(b.title));
}

export interface AttentionGroup {
  subject: string;
  title: string;
  /** The worst severity among its reasons. */
  severity: Severity;
  reasons: string[];
  /** Where the worst reason leads. */
  url: string;
  queryParams?: Record<string, string>;
}

/** One entry per workspace or admin, with every reason listed, ordered worst first. Expects `items` sorted worst first. */
export function groupAttention(items: readonly AttentionItem[]): AttentionGroup[] {
  const groups = new Map<string, AttentionGroup>();
  for (const item of items) {
    const group = groups.get(item.subject);
    if (group) {
      group.reasons.push(item.detail);
    } else {
      groups.set(item.subject, {
        subject: item.subject, title: item.title, severity: item.severity,
        reasons: [item.detail], url: item.url, queryParams: item.queryParams
      });
    }
  }
  return [...groups.values()];
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
}

export function subscriptionSegments(subs: readonly PlatformSubscription[]): Segment[] {
  const count = (status: PlatformSubscription['status']) => subs.filter(sub => sub.status === status).length;
  return [
    { key: 'active', label: 'Active', value: count('active'), tone: 'good' },
    { key: 'trialing', label: 'Trial', value: count('trialing'), tone: 'warn' },
    { key: 'past_due', label: 'Past due', value: count('past_due'), tone: 'bad' },
    { key: 'canceled', label: 'Canceled', value: count('canceled'), tone: 'neutral' }
  ];
}

export interface PlanPeople {
  code: string;
  name: string;
  people: number;
  workspaces: number;
}

/** People and workspaces per plan, most people first. */
export function peopleByPlan(subs: readonly PlatformSubscription[]): PlanPeople[] {
  const byPlan = new Map<string, PlanPeople>();
  for (const sub of subs) {
    const row = byPlan.get(sub.planCode) ?? { code: sub.planCode, name: sub.planName, people: 0, workspaces: 0 };
    row.people += sub.userCount;
    row.workspaces += 1;
    byPlan.set(sub.planCode, row);
  }
  return [...byPlan.values()].sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
}

export interface Arc {
  /** Length of the arc as a share of the circle, 0 to 1. */
  length: number;
  /** Where it starts as a share of the circle, 0 to 1. */
  start: number;
}

/** Arcs for a donut. Zero values get no arc. All zeros gives no arcs at all. */
export function donutArcs(values: readonly number[]): Arc[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  let start = 0;
  return values.map(value => {
    const length = total > 0 ? Math.max(0, value) / total : 0;
    const arc = { length, start };
    start += length;
    return arc;
  });
}

/** An SVG polyline path through the values, scaled to fit width x height. A single value draws a flat line. */
export function sparklinePath(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) {
    return '';
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values
    .map((value, index) => {
      const x = values.length > 1 ? index * step : 0;
      const y = max === min ? height / 2 : height - ((value - min) / span) * height;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}
