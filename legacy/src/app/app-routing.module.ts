import { FourZeroFourComponent } from './shared/component/four-zero-four/four-zero-four.component';
import { StatusErrorComponent } from './shared/component/status-error/status-error.component';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from './shared/guard/auth.guard';
import { HomeGuard } from './shared/guard/home.guard';
import { TenantGuard } from './shared/guard/tenant.guard';
const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./landing/landing.component').then(m => m.LandingComponent) },
  { path: 'platform', loadChildren: () => import('src/app/platform/platform.module').then(m => m.PlatformModule) },
  { path: 'status-error', component: StatusErrorComponent },
  {
    path: ':tenant',
    canMatch: [TenantGuard],
    children: [
      { path: '', redirectTo: 'home/dashboard', pathMatch: 'full' },
      { path: 'set-password', loadComponent: () => import('./tenant-public/set-password/set-password.component').then(m => m.SetPasswordComponent) },
      { path: 'home', loadChildren: () => import('src/app/home/home.module').then(m => m.HomeModule), canLoad: [HomeGuard] },
      { path: 'auth', loadChildren: () => import('src/app/auth/auth.module').then(m => m.AuthModule), canLoad: [AuthGuard] },
    ]
  },
  { path: '**', component: FourZeroFourComponent }
];
@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
