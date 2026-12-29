import { TENANT_NAV, availableNav, groupNav, splitNav, visibleNav } from './tenant-nav';

describe('tenant navigation', () => {
  const holding = (...codes: string[]) => (permission: string) => codes.includes(permission);
  const ids = (items: { id: string }[]) => items.map(item => item.id);

  it('shows every page to someone who holds every permission, as Admin does', () => {
    const everything = new Set(TENANT_NAV.flatMap(item => item.permissions));
    expect(ids(visibleNav(permission => everything.has(permission)))).toEqual(ids([...TENANT_NAV]));
  });

  it('always shows the dashboard, and nothing else to someone with no permissions', () => {
    expect(ids(visibleNav(holding()))).toEqual(['dashboard']);
  });

  it('shows pages on any one of their permissions', () => {
    expect(ids(visibleNav(holding('stock.view')))).toEqual(['dashboard', 'stock', 'locations']);
    expect(ids(visibleNav(holding('products.manage')))).toEqual(['dashboard', 'products', 'units']);
  });

  it('keeps people and workspace pages behind their own permission', () => {
    expect(ids(visibleNav(holding('users.manage', 'settings.manage')))).toEqual(['dashboard', 'users', 'billing-settings', 'settings']);
  });

  it('shows contacts to people who manage them, under Sales', () => {
    expect(ids(visibleNav(holding('parties.manage')))).toEqual(['dashboard', 'parties']);
    const groups = groupNav(visibleNav(holding('parties.manage', 'stock.view')));
    expect(groups.map(group => group.label)).toEqual([null, 'Inventory', 'Sales']);
  });
  it('shows the counter and bills to the people who make or read bills', () => {
    expect(ids(visibleNav(holding('bills.create')))).toEqual(['dashboard', 'new-bill', 'bills', 'returns', 'quotes']);
    expect(ids(visibleNav(holding('bills.view')))).toEqual(['dashboard', 'bills', 'returns']);
    expect(ids(visibleNav(holding('bills.void')))).toEqual(['dashboard', 'bills', 'returns']);
  });
  it('shows quotations to the people who make, approve or bill them', () => {
    expect(ids(visibleNav(holding('quotes.create')))).toEqual(['dashboard', 'new-quote', 'quotes']);
    expect(ids(visibleNav(holding('quotes.approve')))).toEqual(['dashboard', 'quotes']);
  });
  it('shows credit to the people who may see or collect it', () => {
    expect(ids(visibleNav(holding('khata.view')))).toEqual(['dashboard', 'credit']);
    expect(ids(visibleNav(holding('khata.collect')))).toEqual(['dashboard', 'credit']);
  });
  it('groups items under headings and leaves empty groups out', () => {
    const groups = groupNav(visibleNav(holding('stock.view')));
    expect(groups.map(group => group.label)).toEqual([null, 'Inventory']);
    expect(ids(groups[1].items)).toEqual(['stock', 'locations']);
  });

  it('puts daily work in the primary menu and administration in the secondary menu', () => {
    const everything = new Set(TENANT_NAV.flatMap(item => item.permissions));
    const { primary, secondary } = splitNav(groupNav(visibleNav(permission => everything.has(permission))));
    expect(primary.map(group => group.id)).toEqual(['overview', 'catalog', 'inventory', 'sales']);
    expect(secondary.map(group => group.id)).toEqual(['people', 'workspace']);
    expect(ids(secondary.flatMap(group => group.items))).toEqual(['users', 'roles', 'billing-settings', 'settings']);
  });

  it('leaves the secondary menu empty for someone with no administration permissions', () => {
    const { primary, secondary } = splitNav(groupNav(visibleNav(holding('stock.view'))));
    expect(primary.length).toBe(2);
    expect(secondary).toEqual([]);
  });

  it('has unique ids and paths', () => {
    expect(new Set(TENANT_NAV.map(item => item.id)).size).toBe(TENANT_NAV.length);
    expect(new Set(TENANT_NAV.map(item => item.path)).size).toBe(TENANT_NAV.length);
  });

  it('offers every page that has a route to a holder of its permissions', () => {
    const everything = new Set(TENANT_NAV.flatMap(item => item.permissions));
    expect(ids(availableNav(permission => everything.has(permission)))).toEqual(ids([...TENANT_NAV]));
    expect(ids(availableNav(holding('stock.view', 'locations.manage')))).toEqual(['dashboard', 'stock', 'locations']);
  });
  it('shows referral fees to the people who may see or pay them', () => {
    expect(ids(visibleNav(holding('referrals.view')))).toEqual(['dashboard', 'referrals']);
    expect(ids(visibleNav(holding('referrals.manage')))).toEqual(['dashboard', 'referrals']);
    expect(ids(visibleNav(holding('quotes.create')))).not.toContain('referrals');
  });
});
