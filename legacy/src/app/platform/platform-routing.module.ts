import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { PlatformGuard } from '../shared/guard/platform.guard';
import { PlatformDashboardComponent } from './components/platform-dashboard/platform-dashboard.component';
import { PlatformLoginComponent } from './components/platform-login/platform-login.component';
const routes: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'login', component: PlatformLoginComponent },
  { path: 'dashboard', component: PlatformDashboardComponent, canActivate: [PlatformGuard] },
];
@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class PlatformRoutingModule { }
