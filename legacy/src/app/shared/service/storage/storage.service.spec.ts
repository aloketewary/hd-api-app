import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from 'src/environments/environment';
import { ENCRYPTION_SECRET_KEY } from 'src/app/shared/util/injection.token';
import { SnackBarService } from '../common/snack-bar/snack-bar.service';
import { LoggerService } from '../log/logger.service';
import { SupabaseService } from '../supabase/supabase.service';
import { StorageService } from './storage.service';
describe('StorageService', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: ENCRYPTION_SECRET_KEY, useValue: environment.SECRET_KEY },
      { provide: SnackBarService, useValue: jasmine.createSpyObj('SnackBarService', ['open']) },
      { provide: LoggerService, useValue: jasmine.createSpyObj('LoggerService', ['debug', 'info', 'error']) },
      { provide: SupabaseService, useValue: jasmine.createSpyObj('SupabaseService', ['onAuthStateChange']) },
    ]
  }));
  it('should be created', () => {
    const service: StorageService = TestBed.inject(StorageService);
    expect(service).toBeTruthy();
  });
});
