import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { LoggerService } from '../../log/logger.service';
import { SnackBarService } from '../snack-bar/snack-bar.service';
import { AppDialogService } from './app-dialog.service';
import { CommonDialogService } from './common-dialog.service';
describe('CommonDialogService', () => {
  let service: CommonDialogService;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AppDialogService, useValue: jasmine.createSpyObj('AppDialogService', ['open', 'closeAll']) },
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
      ]
    });
    service = TestBed.inject(CommonDialogService);
  });
  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
