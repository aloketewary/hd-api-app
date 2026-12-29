import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { TenantService } from '../tenant/tenant.service';
import { AuthService } from './auth.service';

/**
 * Tenant pages that need a signed-in member of the workspace. Everyone else goes to the workspace login page.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const tenants = inject(TenantService);
  const router = inject(Router);
  if (await auth.load()) {
    return true;
  }
  return router.createUrlTree([tenants.link('/auth/login')], { queryParams: { returnUrl: state.url } });
};

/**
 * The login page. Someone already signed in goes straight to the workspace.
 */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const tenants = inject(TenantService);
  const router = inject(Router);
  if (await auth.load()) {
    return router.parseUrl(tenants.link('/home'));
  }
  return true;
};

/**
 * Pages that need a permission of the user's role. With several permissions, holding any one of them is enough.
 * Everyone else goes to the dashboard.
 * Use it as canActivate: [permissionGuard('users.manage')] or [permissionGuard('stock.view', 'locations.manage')].
 */
export function permissionGuard(...permissions: string[]): CanActivateFn {
  return async () => {
    const auth = inject(AuthService);
    const tenants = inject(TenantService);
    const router = inject(Router);
    await auth.load();
    if (permissions.some(permission => auth.can(permission))) {
      return true;
    }
    return router.parseUrl(tenants.link('/home/dashboard'));
  };
}
