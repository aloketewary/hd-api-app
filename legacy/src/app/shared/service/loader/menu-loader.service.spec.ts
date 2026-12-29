import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { LoggerService } from '../log/logger.service';
import { MenuLoaderService } from './menu-loader.service';
describe('MenuLoaderService', () => {
  let service: MenuLoaderService;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'log', 'error']) },
      ]
    });
    service = TestBed.inject(MenuLoaderService);
  });
  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
