import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, RouterModule } from '@angular/router';
import { L10N_CONFIG, L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { StorageService } from '../../../shared/service/storage/storage.service';
import { LoginService } from '../../services/login.service';
import { LoginComponent } from './login.component';
describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  beforeEach(waitForAsync(() => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    TestBed.configureTestingModule({
      declarations: [ LoginComponent ],
      imports: [SharedModule, RouterModule],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: L10N_CONFIG, useValue: TranslationLoaderService },
        { provide: LoginService, useValue: jasmine.createSpyObj('LoginService', ['signin', 'logout']) },
        { provide: StorageService, useValue: jasmine.createSpyObj('StorageService', ['getLocalData', 'setLocalData', 'getUserData']) },
      ]
    })
    .compileComponents();
  }));
  beforeEach(() => {
    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
