import { waitForAsync, ComponentFixture, TestBed } from '@angular/core/testing';
import { L10N_LOCALE, L10nTranslationService } from 'angular-l10n';
import { SharedModule } from '../../shared.module';
import { TranslationLoaderService } from '../../service/loader/translation-loader.service';
import { NoNetworkComponent } from './no-network.component';
describe('NoNetworkComponent', () => {
  let component: NoNetworkComponent;
  let fixture: ComponentFixture<NoNetworkComponent>;
  beforeEach(waitForAsync(() => {
    const translation = jasmine.createSpyObj('L10nTranslationService', ['translate', 'onChange', 'onError', 'setLocale']);
    translation.translate.and.callFake((key: string) => key);
    TestBed.configureTestingModule({
      imports: [SharedModule],
      providers: [
        { provide: L10nTranslationService, useValue: translation },
        { provide: L10N_LOCALE, useValue: TranslationLoaderService.defaultLocale },
      ]
    })
    .compileComponents();
  }));
  beforeEach(() => {
    fixture = TestBed.createComponent(NoNetworkComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
