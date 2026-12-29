import { Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { environment } from 'src/environments/environment';
import { BrandingRow, Tenant, TenantTheme } from '../../model/tenant';
import { normalizeTenantSlug } from '../../util/tenant-slug';
import { applyTenantTheme } from '../../util/tenant-theme';
import { DataHandlerService } from '../handler/data-handler.service';
import { ConfigLoaderService } from '../loader/config-loader.service';
import { SupabaseService } from '../supabase/supabase.service';
import { WebStorageService } from '../web-storage/web-storage.service';

const TENANT_SLUG_KEY = 'TENANT_SLUG';

/**
 * Holds the tenant named in the URL: looks it up, remembers its slug, applies its theme and config,
 * and builds tenant-prefixed links.
 */
@Injectable({
  providedIn: 'root'
})
export class TenantService {
  private currentTenant: Tenant | null = null;
  // Only active tenants are cached. A missing or suspended tenant is looked up again.
  private readonly active = new Map<string, Tenant>();

  constructor(
    private supabase: SupabaseService,
    private webStorage: WebStorageService,
    private configLoader: ConfigLoaderService,
    private dataHandler: DataHandlerService,
    private title: Title
  ) {}

  get current(): Tenant | null {
    return this.currentTenant;
  }

  /**
   * Slug of the active tenant, or the last one used in this browser, or null.
   */
  get slug(): string | null {
    return this.currentTenant?.slug ?? this.rememberedSlug();
  }

  rememberedSlug(): string | null {
    return this.webStorage.getLocal<string>(TENANT_SLUG_KEY) || null;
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
   * Makes a tenant the active one: remembers its slug, then applies its theme, config and name.
   */
  activate(tenant: Tenant): void {
    if (this.currentTenant === tenant) {
      return;
    }
    this.currentTenant = tenant;
    this.webStorage.setLocal(TENANT_SLUG_KEY, tenant.slug);
    applyTenantTheme(tenant.theme);
    this.configLoader.applyOverrides(tenant.config);
    const appName = tenant.theme?.appName || tenant.name;
    this.dataHandler.projectName = appName;
    this.title.setTitle(appName);
  }

  /**
   * Drops the remembered slug, for example when its tenant no longer exists.
   */
  forget(): void {
    this.webStorage.removeLocal(TENANT_SLUG_KEY);
  }

  /**
   * Prefixes an in-app path with the active tenant slug: link('/home/dashboard') gives '/nandi/home/dashboard'.
   * Without a known tenant it returns '/', which the root route resolves.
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
    const config: Record<string, any> = {};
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
        config[entry.key] = entry.value;
      }
    }
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      status: row.status === 'suspended' ? 'suspended' : 'active',
      theme,
      config
    };
  }

  /**
   * A logo counts only when it sits in the tenant's own folder of the public bucket, so a config row
   * cannot point the login page at an outside address.
   */
  private isOwnLogo(url: string, tenantId: string): boolean {
    return typeof url === 'string'
      && url.startsWith(`${environment.SUPABASE_URL}/storage/v1/object/public/tenant-assets/${tenantId}/`);
  }
}
