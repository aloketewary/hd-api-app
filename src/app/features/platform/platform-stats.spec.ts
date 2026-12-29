import { avatarHue, filterTenants, initials, newestFirst, summarizeTenants } from './platform-stats';
import { PlatformTenant } from './platform.service';

function tenant(overrides: Partial<PlatformTenant>): PlatformTenant {
  return {
    id: 'id',
    slug: 'acme',
    name: 'Acme Hardware',
    status: 'active',
    createdAt: '2025-01-01T00:00:00Z',
    adminEmail: 'owner@acme.test',
    userCount: 1,
    ...overrides
  };
}

describe('platform stats', () => {
  const tenants = [
    tenant({ id: '1', slug: 'acme', userCount: 3 }),
    tenant({ id: '2', slug: 'bolt', name: 'Bolt Supply', status: 'suspended', userCount: 2, createdAt: '2025-03-01T00:00:00Z', adminEmail: null }),
    tenant({ id: '3', slug: 'nails', name: 'Nails Co', createdAt: 'not a date', userCount: 0 })
  ];

  it('counts workspaces, statuses and people', () => {
    expect(summarizeTenants(tenants)).toEqual({ workspaces: 3, active: 2, suspended: 1, people: 5 });
  });

  it('summarizes an empty list as zeros', () => {
    expect(summarizeTenants([])).toEqual({ workspaces: 0, active: 0, suspended: 0, people: 0 });
  });

  it('sorts newest first, puts undated rows last and limits the result', () => {
    expect(newestFirst(tenants).map(t => t.id)).toEqual(['2', '1', '3']);
    expect(newestFirst(tenants, 1).map(t => t.id)).toEqual(['2']);
  });

  it('does not reorder the input', () => {
    newestFirst(tenants);
    expect(tenants.map(t => t.id)).toEqual(['1', '2', '3']);
  });

  it('filters by name, address and admin email, ignoring case and padding', () => {
    expect(filterTenants(tenants, '  BOLT ', 'all').map(t => t.id)).toEqual(['2']);
    expect(filterTenants(tenants, 'OWNER@', 'all').map(t => t.id)).toEqual(['1', '3']);
    expect(filterTenants(tenants, 'nails', 'all').map(t => t.id)).toEqual(['3']);
  });

  it('filters by status together with the query', () => {
    expect(filterTenants(tenants, '', 'suspended').map(t => t.id)).toEqual(['2']);
    expect(filterTenants(tenants, 'acme', 'suspended')).toEqual([]);
  });

  it('makes initials from a name or an email', () => {
    expect(initials('Acme Hardware')).toBe('AH');
    expect(initials('nandi-hardware-store')).toBe('NH');
    expect(initials('owner@acme.test')).toBe('O');
    expect(initials('alok.tewary@example.com')).toBe('AT');
    expect(initials('  ')).toBe('?');
  });

  it('gives the same hue to the same text, ignoring case, within 0 to 359', () => {
    expect(avatarHue('Acme')).toBe(avatarHue('acme'));
    expect(avatarHue('Acme')).not.toBe(avatarHue('Bolt'));
    const hue = avatarHue('a much longer workspace name than usual');
    expect(hue).toBeGreaterThanOrEqual(0);
    expect(hue).toBeLessThan(360);
  });
});
