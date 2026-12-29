import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { PlatformService } from './platform.service';

/**
 * Lets only platform admins reach the platform pages. Everyone else goes to the platform login page.
 */
export const platformGuard: CanActivateFn = async () => {
  const platform = inject(PlatformService);
  const router = inject(Router);
  try {
    if (await platform.isPlatformAdmin()) {
      return true;
    }
  } catch (error) {
    console.error('Platform access check failed', error);
  }
  return router.parseUrl('/platform/login');
};
