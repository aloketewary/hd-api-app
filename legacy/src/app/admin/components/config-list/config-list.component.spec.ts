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
import { ConfigService } from '../../service/config.service';
import { ConfigListComponent } from './config-list.component';
describe('ConfigListComponent', () => {
  let component: ConfigListComponent;
  let fixture: ComponentFixture<ConfigListComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    const configService = jasmine.createSpyObj('ConfigService', ['getConfigList']);
    configService.getConfigList.and.returnValue(of([]));
    await TestBed.configureTestingModule({
      declarations: [ ConfigListComponent ],
      imports: [SharedModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: ConfigService, useValue: configService },
        { provide: AppDialogService, useValue: jasmine.createSpyObj('AppDialogService', ['open']) },
        { provide: CommonDialogService, useValue: jasmine.createSpyObj('CommonDialogService', ['confirm', 'alert']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(ConfigListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
