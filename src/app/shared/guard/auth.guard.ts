import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, Route, Router, RouterStateSnapshot, UrlSegment } from '@angular/router';
import { AuthService } from '../service/auth/auth.service';
@Injectable({
  providedIn: 'root'
})
export class AuthGuard  {
  constructor(private router: Router,
    private auth: AuthService) {
  }
  canActivate(
    next: ActivatedRouteSnapshot,
    state: RouterStateSnapshot): Promise<boolean> {
    return this.canAccess();
  }
  canLoad(
    route: Route,
    segments: UrlSegment[]): Promise<boolean> {
    return this.canAccess();
  }
  /**
   * Lets signed-out users reach the login page. Signed-in users go to the dashboard.
   */
  async canAccess(): Promise<boolean> {
    if (!(await this.auth.load())) {
      return true;
    }
    this.router.navigate([`/home/dashboard/`]);
    return false;
  }
}
