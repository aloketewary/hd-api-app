import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { of } from 'rxjs';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { AppDialogService } from '../../../shared/service/common/dialog/app-dialog.service';
import { CommonDialogService } from '../../../shared/service/common/dialog/common-dialog.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { ProductService } from '../../service/product.service';
import { AdminPriceListComponent } from './admin-price-list.component';
describe('AdminPriceListComponent', () => {
  let component: AdminPriceListComponent;
  let fixture: ComponentFixture<AdminPriceListComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    const productService = jasmine.createSpyObj('ProductService', ['getPageableProductList']);
    productService.getPageableProductList.and.returnValue(of({ content: [], totalElements: 0, totalPages: 0, number: 0, size: 5 }));
    await TestBed.configureTestingModule({
      declarations: [ AdminPriceListComponent ],
      imports: [SharedModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: ProductService, useValue: productService },
        { provide: CommonDialogService, useValue: jasmine.createSpyObj('CommonDialogService', ['confirm', 'alert']) },
        { provide: AppDialogService, useValue: jasmine.createSpyObj('AppDialogService', ['open']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(AdminPriceListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
