import { FourZeroFourComponent } from './shared/component/four-zero-four/four-zero-four.component';
import { StatusErrorComponent } from './shared/component/status-error/status-error.component';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { AuthGuard } from './shared/guard/auth.guard';
import { HomeGuard } from './shared/guard/home.guard';
import { SetupRequiredGuard } from './shared/guard/setup-required.guard';
import { SetupCompleteGuard } from './shared/guard/setup-complete.guard';

const routes: Routes = [
  { path: '', redirectTo: '/home', pathMatch: 'full' },
  { path: 'setup', loadChildren: () => import('src/app/setup/setup.module').then(m => m.SetupModule), canLoad: [SetupCompleteGuard] },
  { path: 'status-error', component: StatusErrorComponent },
  { path: 'home', loadChildren: () => import('src/app/home/home.module').then(m => m.HomeModule), canLoad: [SetupRequiredGuard, HomeGuard] },
  { path: 'auth', loadChildren: () => import('src/app/auth/auth.module').then(m => m.AuthModule), canLoad: [SetupRequiredGuard, AuthGuard] },
  { path: '**', component: FourZeroFourComponent }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
