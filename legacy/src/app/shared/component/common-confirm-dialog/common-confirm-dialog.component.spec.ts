import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../shared.module';
import { TranslationLoaderService } from '../../service/loader/translation-loader.service';
import { CommonConfirmDialogComponent } from './common-confirm-dialog.component';
describe('CommonConfirmDialogComponent', () => {
  let component: CommonConfirmDialogComponent;
  let fixture: ComponentFixture<CommonConfirmDialogComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    await TestBed.configureTestingModule({
      imports: [SharedModule],
      providers: [
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
        { provide: DynamicDialogRef, useValue: jasmine.createSpyObj('DynamicDialogRef', ['close']) },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(CommonConfirmDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
