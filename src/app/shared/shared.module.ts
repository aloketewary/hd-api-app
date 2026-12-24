import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { L10nIntlModule, L10nTranslationModule } from 'angular-l10n';
import { OptimusImportModule } from '../optimus-import/optimus-import.module';
import { AppSvgIconComponent } from './component/app-svg-icon/app-svg-icon.component';
import { CommonConfirmDialogComponent } from './component/common-confirm-dialog/common-confirm-dialog.component';
import {
  ComponentLoadingComponent
} from './component/component-loading/component-loading.component';
import { FourZeroFourComponent } from './component/four-zero-four/four-zero-four.component';
import { HttpLoaderComponent } from './component/http-loader/http-loader.component';
import { NoDataComponent } from './component/no-data/no-data.component';
import { NoNetworkComponent } from './component/no-network/no-network.component';
import { StatusErrorComponent } from './component/status-error/status-error.component';
import { AuthGuard } from './guard/auth.guard';
import { HomeGuard } from './guard/home.guard';
import { SharedRoutingModule } from './shared-routing.module';



@NgModule({
  declarations: [FourZeroFourComponent, HttpLoaderComponent,
    ComponentLoadingComponent, NoNetworkComponent, CommonConfirmDialogComponent, NoDataComponent, AppSvgIconComponent,
    StatusErrorComponent],
  imports: [
    CommonModule,
    SharedRoutingModule,
    OptimusImportModule,
    L10nTranslationModule,
    L10nIntlModule,
    ReactiveFormsModule,
    FormsModule,
  ],
  providers: [AuthGuard, HomeGuard],
  exports: [
    OptimusImportModule,
    HttpLoaderComponent,
    L10nTranslationModule,
    L10nIntlModule,
    ReactiveFormsModule,
    FormsModule,
    ComponentLoadingComponent,
    NoNetworkComponent,
    NoDataComponent,
    AppSvgIconComponent,
    StatusErrorComponent,
  ]
})
/**
 * Data is  Secure
 * Lol  data
 * * I am humble to check it
 * ! You guyx are awesome
 */
export class SharedModule { }
