import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { environment } from 'src/environments/environment';
import { SupabaseService } from '../supabase.service';
import { configureDisplay } from '../format/display-format';
import { BrandingRow, Tenant, TenantTheme } from './tenant.model';
import { displayFromPreferences } from './tenant-display';
import { normalizeTenantSlug } from './tenant-slug';
import { applyTenantTheme } from './tenant-theme';

const TENANT_SLUG_KEY = 'hd.tenant';

/**
 * Holds the tenant named in the URL: looks it up, remembers its slug, applies its theme,
 * and builds tenant-prefixed links.
 */
@Injectable({ providedIn: 'root' })
export class TenantService {
  private readonly supabase = inject(SupabaseService);
  private readonly title = inject(Title);

  /** The active tenant, or null outside tenant pages. */
  readonly current = signal<Tenant | null>(null);

  // Only active tenants are cached. A missing or suspended tenant is looked up again.
  private readonly active = new Map<string, Tenant>();

  /**
   * Slug of the active tenant, or the last one used in this browser, or null.
   */
  get slug(): string | null {
    return this.current()?.slug ?? this.rememberedSlug();
  }

  rememberedSlug(): string | null {
    return localStorage.getItem(TENANT_SLUG_KEY) || null;
  }

  /**
   * Looks a tenant up by slug. A suspended tenant is returned with status 'suspended'.
   * @returns the tenant, or null when no tenant has that slug
   * @throws the Supabase error when the lookup fails
   */
  async resolve(slug: string): Promise<Tenant | null> {
    const key = normalizeTenantSlug(slug);
    const cached = this.active.get(key);
    if (cached) {
      return cached;
    }
    const { data, error } = await this.supabase.rpc('get_tenant', { p_slug: key });
    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }
    const tenant = this.toTenant(data);
    if (tenant.status === 'active') {
      this.active.set(tenant.slug, tenant);
    }
    return tenant;
  }

  /**
   * Makes a tenant the active one: remembers its slug, then applies its theme and name.
   */
  activate(tenant: Tenant): void {
    if (this.current() === tenant) {
      return;
    }
    this.current.set(tenant);
    localStorage.setItem(TENANT_SLUG_KEY, tenant.slug);
    applyTenantTheme(tenant.theme);
    configureDisplay(displayFromPreferences(tenant.preferences, tenant.timezone));
    this.title.setTitle(tenant.theme.appName || tenant.name);
  }

  /**
   * Reads the active tenant again and applies the new theme, for after its branding was edited.
   * @throws the Supabase error when the lookup fails
   */
  async refreshCurrent(): Promise<void> {
    const slug = this.current()?.slug;
    if (!slug) {
      return;
    }
    this.active.delete(slug);
    const tenant = await this.resolve(slug);
    if (tenant?.status === 'active') {
      this.current.set(null);
      this.activate(tenant);
    }
  }

  /**
   * Drops the remembered slug, for example when its tenant no longer exists.
   */
  forget(): void {
    localStorage.removeItem(TENANT_SLUG_KEY);
  }

  /**
   * Prefixes an in-app path with the active tenant slug: link('/home/dashboard') gives '/nandi/home/dashboard'.
   * Without a known tenant it returns '/', the landing page.
   */
  link(path: string): string {
    const slug = this.slug;
    if (!slug) {
      return '/';
    }
    return `/${slug}${path.startsWith('/') ? path : '/' + path}`;
  }

  private toTenant(row: any): Tenant {
    const branding: BrandingRow[] = Array.isArray(row.branding) ? row.branding : [];
    const theme: TenantTheme = {};
    const preferences: Record<string, string> = {};
    for (const entry of branding) {
      if (entry.usedFor === 'BRANDING') {
        if (entry.key === 'PRIMARY_COLOR') {
          theme.primaryColor = entry.value;
        } else if (entry.key === 'APP_NAME') {
          theme.appName = entry.value;
        } else if (entry.key === 'LOGO_URL' && this.isOwnLogo(entry.value, row.id)) {
          theme.logoUrl = entry.value;
        }
      } else if (entry.usedFor === 'PREFERENCE') {
        preferences[entry.key] = entry.value;
      }
    }
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      status: row.status === 'suspended' ? 'suspended' : 'active',
      theme,
      preferences,
      timezone: typeof row.timezone === 'string' ? row.timezone : ''
    };
  }

  /**
   * A logo counts only when it sits in the tenant's own folder of the public bucket, so a config row
   * cannot point the login page at an outside address. The database checks this too.
   */
  private isOwnLogo(url: string, tenantId: string): boolean {
    return typeof url === 'string'
      && url.startsWith(`${environment.SUPABASE_URL}/storage/v1/object/public/tenant-assets/${tenantId}/`);
  }
}
