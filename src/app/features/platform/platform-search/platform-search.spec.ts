import { PAGE_ITEMS, searchItems, workspaceItems } from './platform-search';
import { PlatformTenant } from '../platform.service';

function tenant(slug: string, name: string, adminEmail: string | null = null): PlatformTenant {
  return { id: slug, slug, name, status: 'active', createdAt: '2026-01-01T00:00:00Z', adminEmail, userCount: 1 };
}

describe('platform search', () => {
  const items = [
    ...PAGE_ITEMS,
    ...workspaceItems([tenant('acme', 'Acme Hardware', 'owner@acme.test'), tenant('bolt-co', 'Bolt Supply')])
  ];

  it('lists only pages and actions for an empty query', () => {
    const result = searchItems(items, '  ');
    expect(result.length).toBe(PAGE_ITEMS.length);
    expect(result.every(item => item.kind === 'page' || item.kind === 'action')).toBeTrue();
  });

  it('creates a workspace row and a subscription row per workspace', () => {
    const result = searchItems(items, 'acme');
    expect(result.map(item => item.id)).toEqual(['ws:acme', 'sub:acme']);
    expect(result[0].queryParams).toEqual({ q: 'acme' });
    expect(result[1].url).toBe('/platform/subscriptions');
  });

  it('ranks a label prefix above a word prefix above a substring', () => {
    const ranked = searchItems(
      workspaceItems([tenant('a', 'Hardware Acme'), tenant('b', 'Acme Hardware'), tenant('c', 'Pacme')]).filter(i => i.kind === 'workspace'),
      'acme'
    );
    expect(ranked.map(item => item.id)).toEqual(['ws:b', 'ws:a', 'ws:c']);
  });

  it('matches the admin email and the address, but not unrelated text', () => {
    expect(searchItems(items, 'owner@').map(item => item.id)).toEqual(['ws:acme', 'sub:acme']);
    expect(searchItems(items, 'bolt-co').length).toBe(2);
    expect(searchItems(items, 'zzz')).toEqual([]);
  });

  it('requires every word to match', () => {
    expect(searchItems(items, 'acme sub').map(item => item.id)).toEqual(['sub:acme']);
    expect(searchItems(items, 'acme bolt')).toEqual([]);
  });

  it('finds pages and the create action by keyword', () => {
    expect(searchItems(items, 'plans')[0].id).toBe('page:subscriptions');
    expect(searchItems(items, 'new')[0].id).toBe('action:create');
  });

  it('finds the platform admins page and the add-admin action', () => {
    expect(searchItems(items, 'super')[0].id).toBe('page:admins');
    const invite = searchItems(items, 'add platform')[0];
    expect(invite.id).toBe('action:add-admin');
    expect(invite.queryParams).toEqual({ add: '1' });
  });

  it('limits the result', () => {
    expect(searchItems(items, 'a', 3).length).toBe(3);
  });
});
