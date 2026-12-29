import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SnackBarService } from '../common/snack-bar/snack-bar.service';
import { LoggerService } from '../log/logger.service';
import { AbstractHttpService } from './abstract-http.service';
describe('AbstractHttpService', () => {
  let service: AbstractHttpService;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: 'className', useValue: 'AbstractHttpService' },
        { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
      ]
    });
    service = TestBed.inject(AbstractHttpService);
  });
  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
