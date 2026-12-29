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
import { ProductUnitService } from '../../service/product-unit.service';
import { AdminProductUnitListComponent } from './admin-product-unit-list.component';
describe('AdminProductUnitListComponent', () => {
  let component: AdminProductUnitListComponent;
  let fixture: ComponentFixture<AdminProductUnitListComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    const productUnitService = jasmine.createSpyObj('ProductUnitService', ['getProductUnitList']);
    productUnitService.getProductUnitList.and.returnValue(of([]));
    await TestBed.configureTestingModule({
      declarations: [ AdminProductUnitListComponent ],
      imports: [SharedModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: ProductUnitService, useValue: productUnitService },
        { provide: CommonDialogService, useValue: jasmine.createSpyObj('CommonDialogService', ['confirm', 'alert']) },
        { provide: AppDialogService, useValue: jasmine.createSpyObj('AppDialogService', ['open']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(AdminProductUnitListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
