import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, RouterModule } from '@angular/router';
import { L10N_CONFIG, L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { CommonDialogService } from '../../../shared/service/common/dialog/common-dialog.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { AuthService } from '../../../shared/service/auth/auth.service';
import { StorageService } from '../../../shared/service/storage/storage.service';
import { HomeComponent } from './home.component';
describe('HomeComponent', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    // No user is signed in: getToken() returns null and isAdmin() returns false.
    const authService = jasmine.createSpyObj('AuthService', ['load', 'clear', 'logout', 'getToken', 'isAdmin']);
    authService.getToken.and.returnValue(null);
    authService.isAdmin.and.returnValue(false);
    await TestBed.configureTestingModule({
      declarations: [ HomeComponent ],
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
        { provide: CommonDialogService, useValue: jasmine.createSpyObj('CommonDialogService', ['confirm', 'alert']) },
        { provide: AuthService, useValue: authService },
        { provide: StorageService, useValue: jasmine.createSpyObj('StorageService', ['getLocalData', 'getUserData', 'remove']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
