/**
 * Per-tenant look, read from the tenant's public BRANDING configs. Every field is optional;
 * a missing field keeps the app default.
 */
export interface TenantTheme {
  /** Base brand color as #rrggbb (config key PRIMARY_COLOR). A 50 to 950 scale is generated from it. */
  primaryColor?: string;
  /** Overrides the company name in the app header and the browser tab title (config key APP_NAME). */
  appName?: string;
  /** Logo in the tenant's own folder of the tenant-assets bucket (config key LOGO_URL). */
  logoUrl?: string;
}

/**
 * Public tenant record built from the get_tenant database function.
 */
export interface Tenant {
  id: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  theme: TenantTheme;
  /** PREFERENCE configs, as text. Public data, so no secrets. */
  preferences: Record<string, string>;
  /** IANA name such as Asia/Kolkata. Decides what "today" is and the time shown on bills. Empty when unknown. */
  timezone?: string;
}

/**
 * One configs row as get_tenant returns it.
 */
export interface BrandingRow {
  key: string;
  value: string;
  usedFor: string;
}
