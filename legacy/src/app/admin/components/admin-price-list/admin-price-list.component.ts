import { Component, OnInit, Inject, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ConfigLoaderService } from '../../../shared/service/loader/config-loader.service';
import { L10nLocale, L10nTranslationService, L10N_LOCALE } from 'angular-l10n';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { AppConfig } from '../../../shared/model/app-config';
import { BaseComponent } from '../../../shared/class/base-component';
import { ProductService } from '../../service/product.service';
import { Product, ProductData } from '../../models/product';
import { animate, query, stagger, state, style, transition, trigger } from '@angular/animations';
import { DataHandlerService } from '../../../shared/service/handler/data-handler.service';
import { CommonDialogService } from 'src/app/shared/service/common/dialog/common-dialog.service';
import { AppDialogService } from '../../../shared/service/common/dialog/app-dialog.service';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MOBILE_MAX_WIDTH_QUERY } from '../../../shared/util/breakpoints';
import { AdminPriceManagerComponent } from '../admin-price-manager/admin-price-manager.component';
import { FilesUploadComponent } from '../files-upload/files-upload.component';
import { FilesModel } from 'src/app/shared/model/files-model.model';
import { PriceDatasource } from '../../datasource/price-datasource';
import { debounceTime, distinctUntilChanged, tap } from 'rxjs/operators';
import { fromEvent, Observable, of } from 'rxjs';
import { TableLazyLoadEvent } from '@openng/optimus-ui/table';

@Component({
    selector: 'app-admin-price-list',
    templateUrl: './admin-price-list.component.html',
    styleUrls: ['./admin-price-list.component.scss'],
    animations: [
        trigger('detailExpand', [
            state('collapsed', style({ height: '0px', minHeight: '0', display: 'none' })),
            state('expanded', style({ height: '*' })),
            transition('expanded <=> collapsed', animate('225ms cubic-bezier(0.4, 0.0, 0.2, 1)')),
        ]),
        trigger('listAnimation', [
            transition('* => *', [
                query(':enter', style({ opacity: 0 }), { optional: true }),
                query(':enter', [
                    style({ opacity: 0 }),
                    stagger(100, [
                        animate('0.5s', style({ opacity: 1 }))
                    ])
                ], { optional: true })
            ])
        ])
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminPriceListComponent extends BaseComponent implements OnInit, OnDestroy {
  config: AppConfig;
  productList: Array<Product>;
  productDataList: Array<ProductData>;
  columns: any[];
  sortField = 'slno';
  sortOrder = 1;
  firstRow = 0;
  rowsPerPage: number;
  expandedRowKeys: { [key: string]: boolean } = {};
  selection: ProductData[] = [];
  productRows$: Observable<ProductData[]>;
  displayedColumns: any[];
  public isSearch: boolean;
  productDataSource: PriceDatasource;
  private filteredValue: string = '';
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    configLoader: ConfigLoaderService,
    private productService: ProductService,
    public dataHandler: DataHandlerService,
    private commonDialog: CommonDialogService,
    private dialog: AppDialogService,
    public media: BreakpointObserver,
  ) {
    super('AdminPriceListComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.productDataSource = new PriceDatasource(this.productService);
    this.productDataSource.loadProductList('', 'asc', 0, this.dataHandler.tablePageSize[0]);
    this.rowsPerPage = this.dataHandler.tablePageSize[0];
    this.productRows$ = this.productDataSource.toList();
  }

  ngOnInit(): void {
    this.columns = [
      {
        columnDef: 'select', header: this.translation.translate('ADMIN.PRODUCT.SELECT'),
        cell: (element: ProductData) => `${element.slno}`
      },
      {
        columnDef: 'slno', header: this.translation.translate('ADMIN.PRODUCT.SL_NO'),
        cell: (element: ProductData) => `${element.slno}`
      },
      {
        columnDef: 'productName', header: this.translation.translate('ADMIN.PRODUCT.NAME'),
        cell: (element: ProductData) => `${element.productName}`
      },
      {
        columnDef: 'buyPrice', header: this.translation.translate('ADMIN.PRODUCT.BUY_PRICE'),
        cell: (element: ProductData) => `${element.buyPrice}`
      },
      {
        columnDef: 'wholeSalePrice', header: this.translation.translate('ADMIN.PRODUCT.WHOLE_SALE_PRICE'),
        cell: (element: ProductData) => `${element.wholeSalePrice}`
      },
      {
        columnDef: 'stockTotal', header: this.translation.translate('ADMIN.PRODUCT.STOCK'),
        cell: (element: ProductData) => `${element.stockTotal}`
      },
      {
        columnDef: 'sellingPrice', header: this.translation.translate('ADMIN.PRODUCT.SELLING_PRICE'),
        cell: (element: ProductData) => `${element.sellingPrice}`
      },
    ];
    this.displayedColumns = this.columns.map(c => c.columnDef);
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const sortField = (event.sortField as string) ?? 'slno';
    const sortOrder = event.sortOrder ?? 1;
    const sortChanged = sortField !== this.sortField || sortOrder !== this.sortOrder;
    this.sortField = sortField;
    this.sortOrder = sortOrder;
    this.rowsPerPage = event.rows ?? this.rowsPerPage;
    this.firstRow = sortChanged ? 0 : (event.first ?? 0);
    this.loadProductList();
  }

  applyFilter(filterValue: string): void {
    // server-side search
    if (filterValue != null) {
      filterValue = filterValue.trim(); // Remove whitespace
      filterValue = filterValue.toLowerCase(); // Datasource defaults to lowercase matches
      of(filterValue)
        .pipe(
          debounceTime(150),
          distinctUntilChanged(),
          tap(() => {
            this.filteredValue = filterValue;
            this.firstRow = 0;
            this.loadProductList();
          })
        )
        .subscribe();
    } else {
      this.isSearch = !this.isSearch;
      this.filteredValue = '';
      this.firstRow = 0;
      this.loadProductList();
    }

  }

  ngOnDestroy(): void {
  }

  deleteProduct(row: ProductData): void {
    this.commonDialog.confirm(
      this.translation.translate('ADMIN.PRODUCT.MODAL.TITLE', { keyName: row.productName }),
      this.translation.translate('ADMIN.PRODUCT.MODAL.SUB_TITLE'), 'delete-alert',
      this.translation.translate('ADMIN.PRODUCT.BUTTON.MODAL.DELETE'),
      this.translation.translate('ADMIN.PRODUCT.BUTTON.MODAL.CANCEL')
    ).subscribe(confirmation => {
      if (confirmation) {
        this.productService.deleteProduct(row).subscribe(data => {
          if (data) {
            this.showMessage(`${row.productName} removed from the list.`);
            this.loadProductList();
          }
        });
      }
    });
  }

  loadProductList(): void {
    let sortActive = '';
    if (this.sortField != 'slno') {
      sortActive = `${this.sortField},`;
    }
    const sortDirection = this.sortOrder === -1 ? 'desc' : 'asc';
    this.productDataSource.loadProductList(
      this.filteredValue,
      `${sortActive}${sortDirection}`,
      Math.floor(this.firstRow / this.rowsPerPage),
      this.rowsPerPage);
    this.selection = [];
  }

  manageProductDialog(productModel?: ProductData): void {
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
    const dialogRef = this.dialog.open(AdminPriceManagerComponent, {
      disableClose: true,
      maxWidth: MAX_WIDTH,
      minHeight: MIN_HEIGHT,
      minWidth: MIN_WIDTH,
      maxHeight: MAX_HEIGHT,
      inputValues: {
        productModel: productModel ? productModel : new ProductData(),
        isEditMode: productModel ? true : false
      }
    });
    dialogRef.afterClosed().subscribe((result: ProductData) => {
      if (result) {
        this.showMessage(`${result.productName} ${productModel ? 'Updated the Product.' : 'Product added.'}`);
        this.loadProductList();
        this.logger.info(this.className, 'upload files of ', result.productName, ' success');
      }
    });
  }

  deleteListProduct(): void {
    this.commonDialog.confirm(
      this.translation.translate('ADMIN.PRODUCT.MODAL.TITLE', { keyName: 'Products' }),
      this.translation.translate('ADMIN.PRODUCT.MODAL.SUB_TITLE'), 'delete-alert',
      this.translation.translate('ADMIN.PRODUCT.BUTTON.MODAL.DELETE'),
      this.translation.translate('ADMIN.PRODUCT.BUTTON.MODAL.CANCEL')
    ).subscribe(confirmation => {
      if (confirmation) {
        const ids = this.selection.map(val => val.id);
        this.productService.deleteAllProduct<ProductData>(ids).subscribe(data => {
          if (data) {
            this.showMessage(`${ids} removed from the list.`);
            this.loadProductList();
          }
        });
      }
    });
  }

  uploadFileDialog(): void {
    let maxWidth = '80vw';
    let minWidth = '60vw';
    let maxHeight = 'auto';
    let minHeight = 'auto';
    if (this.media.isMatched(MOBILE_MAX_WIDTH_QUERY)) {
      maxWidth = '100vw';
      minWidth = '100vw';
      maxHeight = '100vh';
      minHeight = '100vh';
    }
    const dialogRef = this.dialog.open(FilesUploadComponent, {
      disableClose: true,
      maxWidth,
      minHeight,
      minWidth,
      maxHeight,
      inputValues: { config: this.config }
    });
    dialogRef.afterClosed().subscribe((result: FilesModel) => {
      if (result) {
        this.loadProductList();
        this.showMessage(`${result.fileName} Added to the list.`);
        this.logger.info(this.className, 'upload files of ', result.fileName, ' success');
      }
    });
  }

  toggleExpand(row: ProductData): void {
    this.expandedRowKeys = this.expandedRowKeys[row.id] ? {} : { [row.id]: true };
  }

  onRowClicked(row) {
    console.log('Row clicked: ', row);
  }
}
