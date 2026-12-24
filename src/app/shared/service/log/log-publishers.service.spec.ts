import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SnackBarService } from '../common/snack-bar/snack-bar.service';
import { LogLoaderService } from './log-loader.service';
import { LogPublishersService } from './log-publishers.service';
describe('LogPublishersService', () => {
  beforeEach(() => {
    const logLoader = jasmine.createSpyObj<LogLoaderService>('LogLoaderService', ['getLogPublisherData']);
    logLoader.getLogPublisherData.and.returnValue([]);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LogLoaderService, useValue: logLoader },
      ]
    });
  });
  it('should be created', () => {
    const service: LogPublishersService = TestBed.inject(LogPublishersService);
    expect(service).toBeTruthy();
  });
});
