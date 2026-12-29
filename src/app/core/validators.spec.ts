import { FormControl } from '@angular/forms';
import { trimmedEmail } from './validators';

describe('trimmedEmail', () => {
  it('accepts an address with spaces around it', () => {
    expect(trimmedEmail(new FormControl('  owner@example.com '))).toBeNull();
  });

  it('rejects a bad address', () => {
    expect(trimmedEmail(new FormControl('owner@'))).toEqual({ email: true });
  });

  it('leaves an empty value to the required validator', () => {
    expect(trimmedEmail(new FormControl(''))).toBeNull();
  });
});
