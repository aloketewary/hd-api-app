import { Component, Inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MOBILE_MAX_WIDTH_QUERY } from 'src/app/shared/util/breakpoints';
import { L10nLocale, L10nTranslationService, L10N_LOCALE } from 'angular-l10n';
import { BaseComponent } from 'src/app/shared/class/base-component';
import { AppConfig } from 'src/app/shared/model/app-config';
import { AppDialogService } from 'src/app/shared/service/common/dialog/app-dialog.service';
import { CommonDialogService } from 'src/app/shared/service/common/dialog/common-dialog.service';
import { SnackBarService } from 'src/app/shared/service/common/snack-bar/snack-bar.service';
import { DataHandlerService } from 'src/app/shared/service/handler/data-handler.service';
import { ConfigLoaderService } from 'src/app/shared/service/loader/config-loader.service';
import { LoggerService } from 'src/app/shared/service/log/logger.service';
import { ProductUnit } from '../../models/product-unit';
import { ProductUnitService } from '../../service/product-unit.service';
import { AdminProductUnitComponent } from '../admin-product-unit/admin-product-unit.component';

@Component({
    selector: 'app-admin-product-unit-list',
    templateUrl: './admin-product-unit-list.component.html',
    styleUrls: ['./admin-product-unit-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminProductUnitListComponent extends BaseComponent implements OnInit {

  config: AppConfig;
  productUnitList: Array<ProductUnit>;
  isLoading: boolean;
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    configLoader: ConfigLoaderService,
    public dataHandler: DataHandlerService,
    private dialog: AppDialogService,
    public media: BreakpointObserver,
    private productUnitService: ProductUnitService,
    private commonDialog: CommonDialogService
  ) {
    super('AdminProductUnitListComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.productUnitList = new Array<ProductUnit>(0);
  }

  ngOnInit(): void {
    this.fetchServiceData();
  }

  fetchServiceData(): void {
    this.isLoading = true;
    this.productUnitService.getProductUnitList<ProductUnit>().subscribe(data => {
      this.logger.info(this.className, `fetched data is ${data}`);
      if (data != null) {
        this.productUnitList = data;
      }
      this.isLoading = false;
    });
  }

  manageProductUnitDialog(unit?: ProductUnit): void {
    let MAX_WIDTH = '80vw';
    let MIN_WIDTH = '60vw';
    let MAX_HEIGHT = 'auto';
    let MIN_HEIGHT = 'auto';
    if (this.media.isMatched(MOBILE_MAX_WIDTH_QUERY)) {
      MAX_WIDTH = '100vw';
      MIN_WIDTH = '100vw';
      MAX_HEIGHT = '100vh';
      MIN_HEIGHT = '100vh';
    }
    const dialogRef = this.dialog.open(AdminProductUnitComponent, {
      disableClose: true,
      maxWidth: MAX_WIDTH,
      minHeight: MIN_HEIGHT,
      minWidth: MIN_WIDTH,
      maxHeight: MAX_HEIGHT,
      inputValues: {
        productUnit: unit ? unit : new ProductUnit(),
        isEditMode: unit ? true : false
      }
    });
    dialogRef.afterClosed().subscribe((result: ProductUnit) => {
      if (result) {
        this.showMessage(`${result.name} ${unit ? 'Updated the Unit.' : 'Added to the list.'}`);
        this.productUnitList.push(result);
        this.logger.info(this.className, 'upload files of ', result.name, ' success');
      }
    });
  }

  deleteConfig(productUnit: ProductUnit): void{
    this.commonDialog.confirm(
      this.translation.translate('ADMIN.CONFIG.MODAL.TITLE', { keyName: productUnit.name }),
      this.translation.translate('ADMIN.CONFIG.MODAL.SUB_TITLE'), 'delete-alert',
      this.translation.translate('ADMIN.CONFIG.BUTTON.MODAL.DELETE'),
      this.translation.translate('ADMIN.CONFIG.BUTTON.MODAL.CANCEL')
    ).subscribe(confirmation => {
      if (confirmation) {
        this.productUnitService.deleteProductUnit(productUnit).subscribe(data => {
          if (data) {
            this.showMessage(`${productUnit.name} removed from the list.`);
            this.productUnitList.splice(this.productUnitList.indexOf(productUnit));
          }
        });
      }
    });
  }

  getMultipleWithName(id: string): string {
    const productUnits = this.config.UNITS as Array<ProductUnit>;
    const units = productUnits.filter(val => val.id === id);
    if (units.length > 0) {
      return `${units[0].name} (${units[0].unit})`;
    } else { return ''; }
  }
}
