import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { of } from 'rxjs';
import { SharedModule } from '../../../shared/shared.module';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { TranslationLoaderService } from '../../../shared/service/loader/translation-loader.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { AdminDashboardService } from '../../service/admin-dashboard.service';
import { AdminDashboardComponent } from './admin-dashboard.component';
describe('AdminDashboardComponent', () => {
  let component: AdminDashboardComponent;
  let fixture: ComponentFixture<AdminDashboardComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    const dashboardService = jasmine.createSpyObj('AdminDashboardService', ['getDashboardInfo']);
    dashboardService.getDashboardInfo.and.returnValue(of({ CONFIG: 0, PRODUCT: 0, USER: 0, PRODUCT_UNIT: 0 }));
    await TestBed.configureTestingModule({
      declarations: [ AdminDashboardComponent ],
      imports: [SharedModule],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: AdminDashboardService, useValue: dashboardService },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(AdminDashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
