import { TestBed } from '@angular/core/testing';
import { LogPublishersService } from './log-publishers.service';
import { LoggerService } from './logger.service';
describe('LoggerService', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      { provide: LogPublishersService, useValue: jasmine.createSpyObj('LogPublishersService', ['buildPublishers'], { publishers: [] }) },
    ]
  }));
  it('should be created', () => {
    const service: LoggerService = TestBed.inject(LoggerService);
    expect(service).toBeTruthy();
  });
});
