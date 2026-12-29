import { L10nConfig } from 'angular-l10n';
import { TranslationLoaderService } from './translation-loader.service';
describe('TranslationLoaderService', () => {
  let config: L10nConfig;
  beforeEach(() => {
    config = TranslationLoaderService;
  });
  it('should be created', () => {
    expect(config).toBeTruthy();
  });
});
