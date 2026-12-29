import { PlatformTenant } from './platform.service';

export interface PlatformSummary {
  workspaces: number;
  active: number;
  suspended: number;
  people: number;
}

export function summarizeTenants(tenants: readonly PlatformTenant[]): PlatformSummary {
  const suspended = tenants.filter(tenant => tenant.status === 'suspended').length;
  return {
    workspaces: tenants.length,
    active: tenants.length - suspended,
    suspended,
    people: tenants.reduce((sum, tenant) => sum + tenant.userCount, 0)
  };
}

/** Newest workspaces first. Rows without a usable date sort last. */
export function newestFirst(tenants: readonly PlatformTenant[], limit = tenants.length): PlatformTenant[] {
  const time = (tenant: PlatformTenant) => {
    const value = Date.parse(tenant.createdAt);
    return Number.isNaN(value) ? -Infinity : value;
  };
  return [...tenants].sort((a, b) => time(b) - time(a)).slice(0, limit);
}

export type StatusFilter = 'all' | 'active' | 'suspended';

/** Case-insensitive match on name, address and admin email, then the status filter. */
export function filterTenants(tenants: readonly PlatformTenant[], query: string, status: StatusFilter): PlatformTenant[] {
  const needle = query.trim().toLowerCase();
  return tenants.filter(tenant => {
    if (status !== 'all' && tenant.status !== status) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return [tenant.name, tenant.slug, tenant.adminEmail ?? ''].some(value => value.toLowerCase().includes(needle));
  });
}

/** Up to two capital letters from a name or an email: "Acme Hardware" gives "AH", "owner@acme.test" gives "O". */
export function initials(text: string): string {
  const words = text.split('@')[0].split(/[\s._\-]+/).filter(Boolean);
  return words.slice(0, 2).map(word => word[0].toUpperCase()).join('') || '?';
}

/** A stable number from 0 to 359 for a text, so the same name always gets the same avatar color. */
export function avatarHue(text: string): number {
  let hash = 0;
  for (const char of text.toLowerCase()) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }
  return hash;
}
