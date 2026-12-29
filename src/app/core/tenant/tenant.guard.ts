import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { isValidTenantSlug, normalizeTenantSlug } from './tenant-slug';
import { TenantService } from './tenant.service';

/**
 * Resolves the tenant named by the first URL segment before any child route matches. It is a canMatch guard, not a
 * resolver, because the auth guards and the login redirects need the active tenant, and resolvers run after guards.
 * An unknown or suspended tenant, and a segment that cannot be a slug, fall through to the 404 route.
 */
export const tenantGuard: CanMatchFn = async (_route, segments) => {
  const tenants = inject(TenantService);
  const router = inject(Router);
  const slug = normalizeTenantSlug(segments[0]?.path);
  if (!isValidTenantSlug(slug)) {
    return false;
  }
  try {
    const tenant = await tenants.resolve(slug);
    if (tenant?.status === 'active') {
      tenants.activate(tenant);
      return true;
    }
    if (!tenant && tenants.rememberedSlug() === slug) {
      tenants.forget();
    }
    return false;
  } catch (error) {
    console.error('Tenant lookup failed', error);
    return router.parseUrl('/status-error');
  }
};
