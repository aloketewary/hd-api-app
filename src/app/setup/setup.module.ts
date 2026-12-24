import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { SharedModule } from 'src/app/shared/shared.module';
import { SetupRoutingModule } from './setup-routing.module';
import { SetupWizardComponent } from './components/setup-wizard/setup-wizard.component';



@NgModule({
  declarations: [SetupWizardComponent],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    SharedModule,
    SetupRoutingModule,
  ]
})
export class SetupModule { }
