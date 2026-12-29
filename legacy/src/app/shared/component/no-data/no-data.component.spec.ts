import { ComponentFixture, TestBed } from '@angular/core/testing';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../shared.module';
import { TranslationLoaderService } from '../../service/loader/translation-loader.service';
import { NoDataComponent } from './no-data.component';
describe('NoDataComponent', () => {
  let component: NoDataComponent;
  let fixture: ComponentFixture<NoDataComponent>;
  beforeEach(async () => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    await TestBed.configureTestingModule({
      imports: [SharedModule],
      providers: [
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
      ]
    })
    .compileComponents();
  });
  beforeEach(() => {
    fixture = TestBed.createComponent(NoDataComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
