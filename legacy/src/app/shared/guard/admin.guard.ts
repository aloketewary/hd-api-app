import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, Route, Router, RouterStateSnapshot, UrlSegment, UrlTree } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../service/auth/auth.service';
import { TenantService } from '../service/tenant/tenant.service';

@Injectable({
  providedIn: 'root'
})
export class AdminGuard  {
  constructor(
    private router: Router,
    private service: AuthService,
    private tenants: TenantService
  ) {

  }
  canActivate(
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
    return this.canAccess();
  }
  canActivateChild(
    childRoute: ActivatedRouteSnapshot,
    state: RouterStateSnapshot): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
    return this.canAccess();
  }
  canLoad(
    route: Route,
    segments: UrlSegment[]): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {
    return this.canAccess();
  }

  async canAccess(): Promise<boolean> {
    // Roles are cached after load(). Without this await, a page refresh would see no roles and redirect.
    await this.service.load();
    if (this.service.isAdmin()) {
      return true;
    }
    this.router.navigate([this.tenants.link('/home/dashboard')]);
    return false;
  }
}
