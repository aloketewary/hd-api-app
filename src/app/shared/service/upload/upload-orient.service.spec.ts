import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SnackBarService } from '../common/snack-bar/snack-bar.service';
import { LoggerService } from '../log/logger.service';
import { UploadOrientService } from './upload-orient.service';
describe('UploadOrientService', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
      { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
    ]
  }));
  it('should be created', () => {
    const service: UploadOrientService = TestBed.inject(UploadOrientService);
    expect(service).toBeTruthy();
  });
});
