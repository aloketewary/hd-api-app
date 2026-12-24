import { Injectable } from '@angular/core';
import { Route, Router, UrlSegment } from '@angular/router';
import { SetupService } from '../../setup/service/setup.service';

@Injectable({
  providedIn: 'root'
})
export class SetupCompleteGuard {
  constructor(
    private router: Router,
    private setup: SetupService) {
  }

  /**
   * Keeps the Setup Wizard closed once setup completes. Shows the status error screen when the status cannot be read.
   */
  async canLoad(
    route: Route,
    segments: UrlSegment[]): Promise<boolean> {
    let completed: boolean;
    try {
      completed = await this.setup.getStatus();
    } catch (error) {
      console.error('Setup status check failed', error);
      this.router.navigate([`/status-error`]);
      return false;
    }
    if (!completed) {
      return true;
    }
    this.router.navigate([`/auth/login`]);
    return false;
  }
}
