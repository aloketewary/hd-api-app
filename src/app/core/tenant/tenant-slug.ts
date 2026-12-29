/**
 * Path words the app owns. A tenant can never use one. Keep in sync with
 * is_reserved_tenant_slug() in supabase/migrations/20261227000000_tenants_and_users.sql.
 */
export const RESERVED_TENANT_SLUGS: readonly string[] = [
  'platform', 'status-error', 'auth', 'home', 'admin', 'set-password',
  'api', 'assets', 'login', 'logout', 'null', 'undefined',
  'about', 'contact', 'privacy', 'terms'
];

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Lowercases and trims a slug from the URL.
 */
export function normalizeTenantSlug(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Turns a company name into a slug suggestion: "Nandi Hardware" gives "nandi-hardware".
 * The result may still be invalid (too short, reserved, empty), so check it with isValidTenantSlug.
 */
export function suggestTenantSlug(companyName: string | null | undefined): string {
  const hyphenated = (companyName ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return hyphenated.slice(0, 40).replace(/-+$/g, '');
}

/**
 * True when the value could be a tenant slug: 3 to 40 chars, lowercase letters, digits and single hyphens.
 */
export function isValidTenantSlug(value: string): boolean {
  return value.length >= 3
    && value.length <= 40
    && SLUG_PATTERN.test(value)
    && !RESERVED_TENANT_SLUGS.includes(value);
}
