import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, RouterModule } from '@angular/router';
import { L10N_CONFIG, L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { AdminHomeComponent } from './admin-home.component';
describe('AdminHomeComponent', () => {
  let component: AdminHomeComponent;
  let fixture: ComponentFixture<AdminHomeComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    await TestBed.configureTestingModule({
      declarations: [ AdminHomeComponent ],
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
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(AdminHomeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
