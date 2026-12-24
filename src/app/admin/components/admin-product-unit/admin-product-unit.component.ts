import { Location } from '@angular/common';
import { Component, Inject, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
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
import { ProductUnit } from '../../models/product-unit';
import { ProductUnitService } from '../../service/product-unit.service';

@Component({
    selector: 'app-admin-product-unit',
    templateUrl: './admin-product-unit.component.html',
    styleUrls: ['./admin-product-unit.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminProductUnitComponent extends BaseComponent  implements OnInit {
  @Input() productUnit: ProductUnit;
  @Input() isEditMode: boolean;
  config: AppConfig;
  productForm: UntypedFormGroup;
  multipleWithSuggestions: string[] = [];
  multipleWith: string;
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    configLoader: ConfigLoaderService,
    private formBuilder: UntypedFormBuilder,
    public dataHandler: DataHandlerService,
    private location: Location,
    private productUnitService: ProductUnitService,
    public dialogRef: DynamicDialogRef
  ) {
    super('AdminProductUnitComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.productUnit = new ProductUnit();
  }

  ngOnInit(): void {
    this.createForm();
    this.productForm.controls.isActive.setValue(this.productUnit.isActive ? this.productUnit.isActive : true);
    this.productForm.controls.readOnly.setValue(this.productUnit.readOnly ? this.productUnit.readOnly : false);
    this.setTitle();
  }

  filterMultipleWith(event: AutoCompleteCompleteEvent): void {
    this.multipleWithSuggestions = this._filter(event.query || '').map(unit => `${unit.name} (${unit.unit})`);
  }

  onMultipleWithSelect(label: string): void {
    const unit = (this.config.UNITS as Array<ProductUnit>).find(u => `${u.name} (${u.unit})` === label);
    if (unit) {
      this.setMultipleWith(unit);
    }
  }

  setTitle(): void {

  }

  createForm(): void {
    this.productForm = this.formBuilder.group({
      name: new UntypedFormControl(this.productUnit.name, Validators.compose([Validators.required])),
      multiple: new UntypedFormControl(this.productUnit.multiple, Validators.compose([Validators.required])),
      multipleWith: new UntypedFormControl(this.getMultipleWithName(this.productUnit.multipleWith), Validators.compose([])),
      readOnly: new UntypedFormControl(this.productUnit.readOnly, Validators.compose([])),
      unit: new UntypedFormControl(this.productUnit.unit, Validators.compose([Validators.required])),
      isActive: new UntypedFormControl(this.productUnit.isActive, Validators.compose([Validators.required]))
    });
  }

  submitHandler(): void {
    if (this.productForm.valid) {
      const bodyData = new ProductUnit()
        .withId(this.productUnit.id)
        .withName(this.productForm.controls.name.value)
        .withMultiple(this.productForm.controls.multiple.value.toFixed(2))
        .withMultipleWith(this.multipleWith)
        .withReadOnly(this.productForm.controls.readOnly.value)
        .withUnit(this.productForm.controls.unit.value)
        .withIsActive(this.productForm.controls.isActive.value);
      if (this.isEditMode) {
        this.productUnitService.updateProductUnit<ProductUnit>(this.productUnit.id, bodyData).subscribe({
          next: data => {
            if (data) {
              this.dialogRef.close(bodyData);
            }
          }
        });
      } else {
        this.productUnitService.addNewProductUnit<ProductUnit>(bodyData).subscribe({
          next: data => {
            if (data) {
              this.dialogRef.close(bodyData);
            }
          }
        });
      }
    }
  }

  goBack(): void {
    this.location.back();
  }

  private _filter(value: string): ProductUnit[] {
    const filterValue = value.toLowerCase();
    const productUnits = this.config.UNITS as Array<ProductUnit>;
    if (this.isEditMode) {
      const filterProductUnits = productUnits.filter(data => data.id !== this.productUnit.id);
      return filterProductUnits.filter(option => option.name.toLowerCase().includes(filterValue));
    }
    return productUnits.filter(option => option.name.toLowerCase().includes(filterValue));
  }

  setMultipleWith(unit: ProductUnit): void {
    this.multipleWith = unit.id;
  }

  getMultipleWithName(id: string): string {
    const productUnits = this.config.UNITS as Array<ProductUnit>;
    const units = productUnits.filter(val => val.id === id);
    if (units.length > 0) {
      return `${units[0].name} (${units[0].unit})`;
    } else { return ''; }
  }

}

