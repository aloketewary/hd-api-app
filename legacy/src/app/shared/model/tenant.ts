/**
 * Per-tenant look, read from the tenant's public BRANDING configs. Every field is optional;
 * a missing field keeps the app default.
 */
export interface TenantTheme {
  /** Base brand color as #rrggbb (config key PRIMARY_COLOR). A 50 to 950 scale is generated from it. */
  primaryColor?: string;
  /** Overrides the project name shown in the app and the browser tab title (config key APP_NAME). */
  appName?: string;
  /** Logo in the tenant's own folder of the tenant-assets bucket (config key LOGO_URL). */
  logoUrl?: string;
}

/**
 * Public tenant record returned by the get_tenant database function.
 */
export interface Tenant {
  id: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  theme: TenantTheme;
  /** PREFERENCE configs merged over the bundled config.json. Public data, so no secrets. */
  config: Record<string, any>;
}

/**
 * One configs row as get_tenant returns it.
 */
export interface BrandingRow {
  key: string;
  value: string;
  usedFor: string;
}
