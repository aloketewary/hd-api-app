import { Injectable } from '@angular/core';
import { Router, UrlTree } from '@angular/router';
import { PlatformService } from '../../platform/service/platform.service';

/**
 * Lets only platform admins reach the platform pages. Everyone else goes to the platform login page.
 */
@Injectable({
  providedIn: 'root'
})
export class PlatformGuard {
  constructor(
    private router: Router,
    private platform: PlatformService) {
  }

  async canActivate(): Promise<boolean | UrlTree> {
    try {
      if (await this.platform.isPlatformAdmin()) {
        return true;
      }
    } catch (error) {
      console.error('Platform access check failed', error);
    }
    return this.router.parseUrl('/platform/login');
  }
}
