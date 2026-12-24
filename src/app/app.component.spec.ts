import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, waitForAsync } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { L10N_CONFIG, L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { of } from 'rxjs';
import { SharedModule } from './shared/shared.module';
import { DataHandlerService } from './shared/service/handler/data-handler.service';
import { SnackBarService } from './shared/service/common/snack-bar/snack-bar.service';
import { TranslationLoaderService } from './shared/service/loader/translation-loader.service';
import { LoggerService } from './shared/service/log/logger.service';
import { StorageService } from './shared/service/storage/storage.service';
import { AppComponent } from './app.component';
describe('AppComponent', () => {
  let translation: jasmine.SpyObj<L10nTranslationService>;
  beforeEach(waitForAsync(() => {
    translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key === 'APP.PROJECT_NAME' ? 'Hardware Dash' : key);
    translation.onChange.and.returnValue(of());
    translation.onError.and.returnValue(of());
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule,
        SharedModule,
      ],
      declarations: [
        AppComponent
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        MessageService,
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error', 'log']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: L10N_CONFIG, useValue: TranslationLoaderService },
        { provide: StorageService, useValue: jasmine.createSpyObj('StorageService', ['getLocalData']) },
      ],
    }).compileComponents();
  }));
  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });
  it(`should have as title 'Hardware Dash'`, () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect(TestBed.inject(DataHandlerService).projectName).toEqual('Hardware Dash');
  });
  it('should render the router outlet when online', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled: HTMLElement = fixture.nativeElement;
    expect(compiled.querySelector('app-no-network')).toBeNull();
    expect(compiled.querySelector('.app-root-style router-outlet')).not.toBeNull();
  });
});
