import { L10nTranslationService } from 'angular-l10n';
import { LoggerService } from '../service/log/logger.service';
import { SnackBarService } from '../service/common/snack-bar/snack-bar.service';
import { BaseComponent } from './base-component';
describe('BaseComponent', () => {
  it('should create an instance', () => {
    const snackBar = jasmine.createSpyObj<SnackBarService>('SnackBarService', ['open']);
    const logger = jasmine.createSpyObj<LoggerService>('LoggerService', ['debug']);
    const translation = jasmine.createSpyObj<L10nTranslationService>('L10nTranslationService', ['setLocale']);
    expect(new BaseComponent('BaseComponent', snackBar, logger, translation)).toBeTruthy();
  });
});
