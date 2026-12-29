import { AfterViewInit, Component, Inject, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { UntypedFormBuilder, UntypedFormControl, UntypedFormGroup, Validators } from '@angular/forms';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { AutoCompleteCompleteEvent } from '@openng/optimus-ui/autocomplete';
import { L10nLocale, L10nTranslationService, L10N_LOCALE } from 'angular-l10n';
import { BaseComponent } from 'src/app/shared/class/base-component';
import { AppConfig } from 'src/app/shared/model/app-config';
import { SnackBarService } from 'src/app/shared/service/common/snack-bar/snack-bar.service';
import { DataHandlerService } from 'src/app/shared/service/handler/data-handler.service';
import { ConfigLoaderService } from 'src/app/shared/service/loader/config-loader.service';
import { LoggerService } from 'src/app/shared/service/log/logger.service';
import { Product, ProductData } from '../../models/product';
import { ProductService } from '../../service/product.service';

@Component({
    selector: 'app-admin-price-manager',
    templateUrl: './admin-price-manager.component.html',
    styleUrls: ['./admin-price-manager.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminPriceManagerComponent extends BaseComponent implements OnInit, AfterViewInit {
  config: AppConfig;
  @Input() productModel: ProductData;
  @Input() isEditMode: boolean;
  productForm: UntypedFormGroup;
  addOrEditText: string;
  unitNames: string[] = [];
  unitSuggestions: string[] = [];
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    configLoader: ConfigLoaderService,
    public dataHandler: DataHandlerService,
    public dialogRef: DynamicDialogRef,
    private formBuilder: UntypedFormBuilder,
    private productService: ProductService,
  ) {
    super('AdminPriceManagerComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.addOrEditText = this.isEditMode ? 'Edit' : 'Add';
   }

  ngOnInit(): void {
    this.createForm();
    this.unitNames = (this.config?.UNITS ?? []).map((u: any) => u.unit);
  }

  filterUnits(event: AutoCompleteCompleteEvent): void {
    const query = (event.query || '').toLowerCase();
    this.unitSuggestions = this.unitNames.filter(u => u.toLowerCase().includes(query));
  }

  ngAfterViewInit(): void {
    this.productForm.controls.isActive.setValue(this.isEditMode ? this.productModel?.isActive : true);
    this.productForm.controls.onSale.setValue(this.isEditMode ? this.productModel?.onSale : false);
  }

  createForm(): void {
    this.productForm = this.formBuilder.group({
      productName: new UntypedFormControl(this.productModel.productName, Validators.compose([Validators.required])),
      buyPrice: new UntypedFormControl(this.productModel.buyPrice, Validators.compose([Validators.required])),
      variantId: new UntypedFormControl(this.productModel.variantId, Validators.compose([])),
      variantIsActive: new UntypedFormControl(this.productModel.variantIsActive, Validators.compose([])),
      onSale: new UntypedFormControl(this.productModel.onSale, Validators.compose([Validators.required])),
      onSalePrice: new UntypedFormControl(this.productModel.onSalePrice, Validators.compose([Validators.required])),
      parentId: new UntypedFormControl(this.productModel.parentId, Validators.compose([Validators.required])),
      sellingPrice: new UntypedFormControl(this.productModel.sellingPrice, Validators.compose([Validators.required])),
      stockTotal: new UntypedFormControl(this.productModel.stockTotal, Validators.compose([Validators.required])),
      variant: new UntypedFormControl(this.productModel.variant, Validators.compose([Validators.required])),
      variantName: new UntypedFormControl(this.productModel.variantName, Validators.compose([Validators.required])),
      wholeSalePrice: new UntypedFormControl(this.productModel.wholeSalePrice, Validators.compose([Validators.required])),
      isActive: new UntypedFormControl(this.productModel.isActive, Validators.compose([])),
      unit: new UntypedFormControl(this.productModel.unit, Validators.compose([])),
      multiText: new UntypedFormControl(this.productModel.multiText, Validators.compose([]))
    });
  }

  submitHandler(): void {
    if (this.productForm.valid) {
      const bodyData = new Product()
        .withId(this.productModel.id)
        .withPproductName(this.productForm.controls.productName.value)
        .withBuyPrice(this.productForm.controls.buyPrice.value)
        .withOnSale(this.productForm.controls.onSale.value)
        .withOnSalePrice(this.productForm.controls.onSalePrice.value)
        .withParentId(this.productForm.controls.parentId.value)
        .withSellingPrice(this.productForm.controls.sellingPrice.value)
        .withStockTotal(this.productForm.controls.stockTotal.value)
        .withVariant(this.productForm.controls.variant.value)
        .withVariantName(this.productForm.controls.variantName.value)
        .withWholeSalePrice(this.productForm.controls.wholeSalePrice.value)
        .withUnit(this.productForm.controls.unit.value)
        .withMultiText('')
        .withIsActive(this.isEditMode ? this.productModel.variantIsActive : true);
      if (this.isEditMode) {
        this.productService.updateProduct<Product>(this.productModel.id, bodyData).subscribe(data => {
          if (data) {
            this.dialogRef.close(bodyData);
          }
        });
      } else {
        this.productService.addNewProduct<Product>(bodyData).subscribe(data => {
          if (data) {
            this.dialogRef.close(bodyData);
          }
        });
      }
    }
  }

}
