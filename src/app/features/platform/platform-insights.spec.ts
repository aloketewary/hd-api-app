import {
  attentionItems,
  donutArcs,
  groupAttention,
  firstName,
  greeting,
  monthlyCreated,
  peopleByPlan,
  sparklinePath,
  subscriptionSegments
} from './platform-insights';
import { PlatformAdmin, PlatformSubscription, PlatformTenant } from './platform.service';

const now = new Date('2026-07-15T10:00:00Z');

function tenant(createdAt: string): PlatformTenant {
  return { id: createdAt, slug: 's', name: 'N', status: 'active', createdAt, adminEmail: null, userCount: 0 };
}

function sub(overrides: Partial<PlatformSubscription>): PlatformSubscription {
  return {
    slug: 'acme', name: 'Acme', tenantStatus: 'active', planCode: 'standard', planName: 'Standard', maxUsers: 25, userCount: 3,
    status: 'active', trialEndsAt: null, currentPeriodEnd: null, notes: null, updatedAt: 'x', ...overrides
  };
}

function admin(overrides: Partial<PlatformAdmin>): PlatformAdmin {
  return { userId: 'u', email: 'a@example.com', isSuper: false, isYou: false, createdAt: '2026-07-01T00:00:00Z', addedByEmail: null, lastSignInAt: '2026-07-02T00:00:00Z', ...overrides };
}

describe('platform insights', () => {
  it('greets by the hour', () => {
    expect(greeting(new Date(2026, 6, 15, 9))).toBe('Good morning');
    expect(greeting(new Date(2026, 6, 15, 13))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 6, 15, 21))).toBe('Good evening');
  });

  it('takes a first name from the email', () => {
    expect(firstName('alok.tewary@example.com')).toBe('Alok');
    expect(firstName('PRIYA_s@example.com')).toBe('Priya');
    expect(firstName('42@example.com')).toBe('');
    expect(firstName(null)).toBe('');
  });

  it('buckets workspaces by month with a running total that includes older ones', () => {
    const buckets = monthlyCreated(
      [tenant('2025-01-10T00:00:00Z'), tenant('2026-03-05T00:00:00Z'), tenant('2026-07-01T00:00:00Z'), tenant('2026-07-14T00:00:00Z'), tenant('bad date')],
      now,
      6
    );
    expect(buckets.map(b => b.label)).toEqual(['Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul']);
    expect(buckets.map(b => b.count)).toEqual([0, 1, 0, 0, 0, 2]);
    expect(buckets.map(b => b.total)).toEqual([1, 2, 2, 2, 2, 4]);
  });

  it('crosses a year boundary', () => {
    const buckets = monthlyCreated([], new Date('2026-02-10T00:00:00Z'), 4);
    expect(buckets.map(b => b.key)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('lists attention items worst first', () => {
    const items = attentionItems(
      [
        sub({ slug: 'a', name: 'Alpha', status: 'past_due' }),
        sub({ slug: 'b', name: 'Beta', status: 'trialing', trialEndsAt: '2026-07-01T00:00:00Z' }),
        sub({ slug: 'c', name: 'Gamma', status: 'trialing', trialEndsAt: '2026-07-18T00:00:00Z' }),
        sub({ slug: 'd', name: 'Delta', userCount: 30 }),
        sub({ slug: 'e', name: 'Eps', tenantStatus: 'suspended' }),
        sub({ slug: 'f', name: 'Fine' }),
        sub({ slug: 'g', name: 'Gone', status: 'canceled', userCount: 99 })
      ],
      [admin({ userId: 'x', email: 'old@example.com', lastSignInAt: null, createdAt: '2026-06-01T00:00:00Z' }), admin({ userId: 'y', lastSignInAt: null, createdAt: '2026-07-14T00:00:00Z' })],
      now
    );
    expect(items.map(i => `${i.severity}:${i.id}`)).toEqual([
      'high:due:a', 'high:expired:b', 'medium:over:d', 'medium:ending:c', 'low:suspended:e', 'low:invite:x'
    ]);
    expect(items[0].queryParams).toEqual({ q: 'a' });
  });

  it('groups reasons by workspace and keeps the worst severity first', () => {
    const items = attentionItems(
      [
        sub({ slug: 'a', name: 'Alpha', tenantStatus: 'suspended', status: 'trialing', trialEndsAt: '2026-07-01T00:00:00Z' }),
        sub({ slug: 'b', name: 'Beta', userCount: 30 })
      ],
      [],
      now
    );
    expect(items.length).toBe(3);
    const groups = groupAttention(items);
    expect(groups.map(g => g.subject)).toEqual(['a', 'b']);
    expect(groups[0]).toEqual(jasmine.objectContaining({ title: 'Alpha', severity: 'high', reasons: ['Trial has ended', 'Workspace is suspended'] }));
    expect(groups[0].url).toBe('/platform/subscriptions');
    expect(groups[1].severity).toBe('medium');
  });

  it('has nothing to report for healthy data', () => {
    expect(attentionItems([sub({})], [admin({})], now)).toEqual([]);
  });

  it('counts subscriptions per status', () => {
    const segments = subscriptionSegments([sub({}), sub({}), sub({ status: 'trialing' }), sub({ status: 'past_due' })]);
    expect(segments.map(s => s.value)).toEqual([2, 1, 1, 0]);
  });

  it('totals people per plan, most first', () => {
    const rows = peopleByPlan([
      sub({ planCode: 'trial', planName: 'Trial', userCount: 2 }),
      sub({ planCode: 'standard', userCount: 10 }),
      sub({ planCode: 'standard', userCount: 5 })
    ]);
    expect(rows).toEqual([
      { code: 'standard', name: 'Standard', people: 15, workspaces: 2 },
      { code: 'trial', name: 'Trial', people: 2, workspaces: 1 }
    ]);
  });

  it('splits a donut by share and handles all zeros', () => {
    expect(donutArcs([1, 1, 2])).toEqual([{ start: 0, length: 0.25 }, { start: 0.25, length: 0.25 }, { start: 0.5, length: 0.5 }]);
    expect(donutArcs([0, 0]).every(arc => arc.length === 0)).toBeTrue();
  });

  it('draws a sparkline path', () => {
    expect(sparklinePath([], 10, 10)).toBe('');
    expect(sparklinePath([1, 3], 10, 10)).toBe('M0.0 10.0 L10.0 0.0');
    expect(sparklinePath([5, 5, 5], 10, 10)).toBe('M0.0 5.0 L5.0 5.0 L10.0 5.0');
    expect(sparklinePath([4], 10, 10)).toBe('M0.0 5.0');
  });
});
