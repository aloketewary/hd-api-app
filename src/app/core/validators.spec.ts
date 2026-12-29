import { FormControl, FormGroup, Validators } from '@angular/forms';
import {
  MAX_MONEY,
  MAX_QUANTITY,
  amountWithin,
  indianPhone,
  matchingPasswords,
  money,
  notInPast,
  quantity,
  todayInput,
  trimmedEmail,
  validationMessage
} from './validators';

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

describe('indianPhone', () => {
  const check = (value: unknown) => indianPhone(new FormControl(value));

  it('accepts a plain mobile number', () => {
    expect(check('9876543210')).toBeNull();
  });
  it('accepts +91, 91 and a leading 0', () => {
    expect(check('+91 98765 43210')).toBeNull();
    expect(check('919876543210')).toBeNull();
    expect(check('09876543210')).toBeNull();
  });
  it('accepts separators and a landline with its STD code', () => {
    expect(check('(011) 2345-6789')).toBeNull();
    expect(check('  98765-43210 ')).toBeNull();
  });
  it('rejects letters, short numbers and long numbers', () => {
    expect(check('98765abcde')).toEqual({ phone: true });
    expect(check('98765')).toEqual({ phone: true });
    expect(check('987654321012')).toEqual({ phone: true });
  });
  it('rejects a number that starts with 0 after the country code', () => {
    expect(check('0123456789')).toEqual({ phone: true });
  });
  it('rejects another country code and a stray +', () => {
    expect(check('+44 7911 123456')).toEqual({ phone: true });
    expect(check('98765+43210')).toEqual({ phone: true });
  });
  it('leaves an empty value to the required validator', () => {
    expect(check('')).toBeNull();
    expect(check(null)).toBeNull();
  });
});

describe('amountWithin, money and quantity', () => {
  it('accepts values inside the limits', () => {
    expect(money(new FormControl(0))).toBeNull();
    expect(money(new FormControl(199.5))).toBeNull();
    expect(money(new FormControl(MAX_MONEY))).toBeNull();
    expect(quantity(new FormControl(12.125))).toBeNull();
    expect(quantity(new FormControl(MAX_QUANTITY))).toBeNull();
  });
  it('rejects a value above the limit', () => {
    expect(money(new FormControl(MAX_MONEY + 1))).toEqual({ tooLarge: { max: MAX_MONEY } });
    expect(quantity(new FormControl(MAX_QUANTITY + 1))).toEqual({ tooLarge: { max: MAX_QUANTITY } });
  });
  it('rejects too many decimals', () => {
    expect(money(new FormControl(1.005))).toEqual({ decimals: { places: 2 } });
    expect(quantity(new FormControl(1.2345))).toEqual({ decimals: { places: 3 } });
  });
  it('does not trip on floating point noise', () => {
    expect(money(new FormControl(0.07))).toBeNull();
    expect(money(new FormControl(1234567.89))).toBeNull();
  });
  it('accepts a number typed as text', () => {
    expect(money(new FormControl('12.50'))).toBeNull();
  });
  it('leaves empty and non-numeric values to other validators', () => {
    expect(money(new FormControl(null))).toBeNull();
    expect(money(new FormControl(''))).toBeNull();
    expect(money(new FormControl('abc'))).toBeNull();
  });
  it('builds a validator for a whole number', () => {
    expect(amountWithin(100, 0)(new FormControl(2.5))).toEqual({ decimals: { places: 0 } });
    expect(amountWithin(100, 0)(new FormControl(101))).toEqual({ tooLarge: { max: 100 } });
  });
});

describe('notInPast', () => {
  it('formats today as yyyy-mm-dd in local time', () => {
    expect(todayInput(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05');
  });
  it('accepts today and later', () => {
    expect(notInPast(new FormControl(todayInput()))).toBeNull();
    expect(notInPast(new FormControl('2999-01-01'))).toBeNull();
  });
  it('rejects an earlier date', () => {
    expect(notInPast(new FormControl('2000-01-01'))).toEqual({ pastDate: true });
  });
  it('leaves an empty value alone', () => {
    expect(notInPast(new FormControl(''))).toBeNull();
  });
});

describe('matchingPasswords', () => {
  const group = (password: string, confirm: string) =>
    new FormGroup({ pw: new FormControl(password), again: new FormControl(confirm) }, { validators: matchingPasswords('pw', 'again') });

  it('passes when both match', () => {
    expect(group('abcd1234', 'abcd1234').errors).toBeNull();
  });
  it('reports a mismatch', () => {
    expect(group('abcd1234', 'abcd12345').errors).toEqual({ mismatch: true });
  });
  it('leaves an empty confirmation to required', () => {
    expect(group('abcd1234', '').errors).toBeNull();
  });
});

describe('validationMessage', () => {
  it('is null for a valid or missing control', () => {
    expect(validationMessage(new FormControl('ok'))).toBeNull();
    expect(validationMessage(null)).toBeNull();
  });
  it('explains each common error', () => {
    expect(validationMessage(new FormControl('', Validators.required))).toBe('This field is required.');
    expect(validationMessage(new FormControl('a', Validators.minLength(3)))).toBe('Use at least 3 characters.');
    expect(validationMessage(new FormControl('abcd', Validators.maxLength(3)))).toBe('Use 3 characters at most.');
    expect(validationMessage(new FormControl(-1, Validators.min(0)))).toBe('Cannot be negative.');
    expect(validationMessage(new FormControl(1, Validators.min(5)))).toBe('Enter 5 or more.');
    expect(validationMessage(new FormControl(101, Validators.max(100)))).toBe('Enter 100 or less.');
    expect(validationMessage(new FormControl('x', trimmedEmail))).toBe('Enter a valid email address.');
    expect(validationMessage(new FormControl('12', indianPhone))).toBe('Enter a 10-digit phone number. A +91 in front is fine.');
    expect(validationMessage(new FormControl(1.005, money))).toBe('Use at most 2 decimal places.');
    expect(validationMessage(new FormControl(2000000000000, money))).toContain('Too large.');
    expect(validationMessage(new FormControl('2000-01-01', notInPast))).toBe('Choose today or a later date.');
  });
  it('reports required before the other errors', () => {
    expect(validationMessage(new FormControl('', [Validators.required, Validators.minLength(3)]))).toBe('This field is required.');
  });
});
