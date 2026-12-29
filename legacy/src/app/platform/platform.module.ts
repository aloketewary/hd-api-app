import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { SharedModule } from 'src/app/shared/shared.module';
import { PlatformDashboardComponent } from './components/platform-dashboard/platform-dashboard.component';
import { PlatformLoginComponent } from './components/platform-login/platform-login.component';
import { PlatformRoutingModule } from './platform-routing.module';
@NgModule({
  declarations: [PlatformLoginComponent, PlatformDashboardComponent],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    SharedModule,
    PlatformRoutingModule,
  ]
})
export class PlatformModule { }
