import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { ProductService } from '../../service/product.service';
import { FilesUploadComponent } from './files-upload.component';
describe('FilesUploadComponent', () => {
  let component: FilesUploadComponent;
  let fixture: ComponentFixture<FilesUploadComponent>;
  beforeEach(waitForAsync(() => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    TestBed.configureTestingModule({
      declarations: [ FilesUploadComponent ],
      imports: [SharedModule],
      providers: [
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'log', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: ProductService, useValue: jasmine.createSpyObj('ProductService', ['uploadProducts']) },
        { provide: DynamicDialogRef, useValue: jasmine.createSpyObj('DynamicDialogRef', ['close']) },
      ]
    })
    .compileComponents();
  }));
  beforeEach(() => {
    fixture = TestBed.createComponent(FilesUploadComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
