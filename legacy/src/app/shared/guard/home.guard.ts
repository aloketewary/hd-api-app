import { Injectable } from '@angular/core';
import { Route, UrlSegment, ActivatedRouteSnapshot, RouterStateSnapshot, Router } from '@angular/router';
import { Location } from '@angular/common';
import { AuthService } from '../service/auth/auth.service';
import { SupabaseService } from '../service/supabase/supabase.service';
import { TenantService } from '../service/tenant/tenant.service';
@Injectable({
  providedIn: 'root'
})
export class HomeGuard  {
  constructor(
    private supabase: SupabaseService,
    private auth: AuthService,
    private router: Router,
    private location: Location,
    private tenants: TenantService) {
  }
  async canActivate(
    next: ActivatedRouteSnapshot,
    state: RouterStateSnapshot): Promise<boolean> {
    if (await this.hasSession()) {
      return true;
    }
    this.router.navigate([this.tenants.link('/auth/login')], { queryParams: { returnUrl: state.url }, queryParamsHandling: null });
    return false;
  }
  async canLoad(
    route: Route,
    segments: UrlSegment[]): Promise<boolean> {
    if (await this.hasSession()) {
      return true;
    }
    this.router.navigate([this.tenants.link('/auth/login')], { queryParams: { returnUrl: this.location.path() }, queryParamsHandling: null });
    return false;
  }
  /**
   * A session counts only when its roles could be loaded, so the cached login data is ready for the page.
   */
  private async hasSession(): Promise<boolean> {
    const { data } = await this.supabase.getSession();
    if (!data.session) {
      return false;
    }
    return !!(await this.auth.load());
  }
}
