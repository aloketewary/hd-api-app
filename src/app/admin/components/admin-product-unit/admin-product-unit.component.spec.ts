import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { ConfigLoaderService } from '../../../shared/service/loader/config-loader.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { ProductUnitService } from '../../service/product-unit.service';
import { AdminProductUnitComponent } from './admin-product-unit.component';
describe('AdminProductUnitComponent', () => {
  let component: AdminProductUnitComponent;
  let fixture: ComponentFixture<AdminProductUnitComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    const configLoader = jasmine.createSpyObj('ConfigLoaderService', ['getConfigData']);
    // The real loader fills UNITS from config.json at app start. The component reads it without a guard.
    configLoader.getConfigData.and.returnValue({ UNITS: [] });
    await TestBed.configureTestingModule({
      declarations: [ AdminProductUnitComponent ],
      imports: [SharedModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: ConfigLoaderService, useValue: configLoader },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: ProductUnitService, useValue: jasmine.createSpyObj('ProductUnitService', ['addNewProductUnit', 'updateProductUnit']) },
        { provide: DynamicDialogRef, useValue: jasmine.createSpyObj('DynamicDialogRef', ['close']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(AdminProductUnitComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
