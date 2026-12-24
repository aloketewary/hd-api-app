import { TestBed } from '@angular/core/testing';

import { EncryptDecryptService } from './encrypt-decrypt.service';

describe('EncryptDecryptServiceService', () => {
  beforeEach(() => TestBed.configureTestingModule({}));

  it('should be created', () => {
    const service: EncryptDecryptService = TestBed.inject(EncryptDecryptService);
    expect(service).toBeTruthy();
  });
});
