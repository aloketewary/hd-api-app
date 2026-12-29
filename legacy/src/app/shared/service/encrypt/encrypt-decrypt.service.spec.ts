import { TestBed } from '@angular/core/testing';
import { ENCRYPTION_SECRET_KEY } from 'src/app/shared/util/injection.token';
import { EncryptDecryptService } from './encrypt-decrypt.service';
describe('EncryptDecryptServiceService', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      { provide: ENCRYPTION_SECRET_KEY, useValue: 'test-secret-key' },
    ]
  }));
  it('should be created', () => {
    const service: EncryptDecryptService = TestBed.inject(EncryptDecryptService);
    expect(service).toBeTruthy();
  });
});
