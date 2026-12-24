import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { ProductData } from '../../models/product';
import { ProductService } from '../../service/product.service';
import { AdminPriceManagerComponent } from './admin-price-manager.component';
describe('AdminPriceManagerComponent', () => {
  let component: AdminPriceManagerComponent;
  let fixture: ComponentFixture<AdminPriceManagerComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    await TestBed.configureTestingModule({
      declarations: [ AdminPriceManagerComponent ],
      imports: [SharedModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: ProductService, useValue: jasmine.createSpyObj('ProductService', ['addNewProduct', 'updateProduct']) },
        { provide: DynamicDialogRef, useValue: jasmine.createSpyObj('DynamicDialogRef', ['close']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(AdminPriceManagerComponent);
    component = fixture.componentInstance;
    // The price-list dialog passes these inputs in add mode (see manageProductDialog).
    component.productModel = new ProductData();
    component.isEditMode = false;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
