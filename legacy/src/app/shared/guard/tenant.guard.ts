import { Injectable } from '@angular/core';
import { Route, Router, UrlSegment, UrlTree } from '@angular/router';
import { TenantService } from '../service/tenant/tenant.service';
import { isValidTenantSlug, normalizeTenantSlug } from '../util/tenant-slug';

/**
 * Resolves the tenant named by the first URL segment before any child route loads.
 * It is a canMatch guard, not a resolver: lazy-route canLoad guards run before resolvers,
 * and they need the active tenant to build their redirect URLs.
 */
@Injectable({
  providedIn: 'root'
})
export class TenantGuard {
  constructor(
    private router: Router,
    private tenants: TenantService) {
  }

  /**
   * Activates an active tenant. An unknown or suspended tenant, and a segment that cannot be a slug,
   * fall through to the 404 route.
   */
  async canMatch(
    route: Route,
    segments: UrlSegment[]): Promise<boolean | UrlTree> {
    const slug = normalizeTenantSlug(segments[0]?.path);
    if (!isValidTenantSlug(slug)) {
      return false;
    }
    try {
      const tenant = await this.tenants.resolve(slug);
      if (tenant?.status === 'active') {
        this.tenants.activate(tenant);
        return true;
      }
      if (!tenant && this.tenants.rememberedSlug() === slug) {
        this.tenants.forget();
      }
      return false;
    } catch (error) {
      console.error('Tenant lookup failed', error);
      return this.router.parseUrl('/status-error');
    }
  }
}
