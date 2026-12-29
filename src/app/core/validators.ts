import { AbstractControl, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';

/** The shortest password a person may choose. Sign-in itself is not limited, so older passwords keep working. */
export const PASSWORD_MIN_LENGTH = 8;

/** Largest money value a `numeric(12, 2)` column holds. */
export const MAX_MONEY = 9_999_999_999.99;

/** Largest quantity a `numeric(14, 3)` column holds. */
export const MAX_QUANTITY = 99_999_999_999.999;

/**
 * Email check that ignores spaces around the address. Phone keyboards often add a trailing space,
 * and the forms trim the value before sending it anyway.
 */
export function trimmedEmail(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : control.value;
  return Validators.email({ value } as AbstractControl);
}

/**
 * Indian phone number: 10 digits that do not start with 0 (mobile, or a landline with its STD code), with an optional
 * `+91`, `91` or leading `0`. Spaces, hyphens and brackets are allowed. An empty value passes, so pair it with
 * `Validators.required` when the number is mandatory.
 */
export function indianPhone(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : '';
  if (value === '') {
    return null;
  }
  if (!/^\+?[\d\s\-()]+$/.test(value)) {
    return { phone: true };
  }
  let digits = value.replace(/\D/g, '');
  if (value.startsWith('+')) {
    if (!digits.startsWith('91')) {
      return { phone: true };
    }
    digits = digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return /^[1-9]\d{9}$/.test(digits) ? null : { phone: true };
}

/**
 * Upper bound and decimal places for a number. Negative values are left to `Validators.min(0)`, and an empty
 * value to `Validators.required`. Errors: `tooLarge` ({ max }) and `decimals` ({ places }).
 */
export function amountWithin(max: number, places: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const raw = control.value;
    if (raw === null || raw === undefined || raw === '') {
      return null;
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      return null;
    }
    if (value > max) {
      return { tooLarge: { max } };
    }
    if (Number(value.toFixed(places)) !== value) {
      return { decimals: { places } };
    }
    return null;
  };
}

/** A price or amount of money: at most {@link MAX_MONEY}, at most 2 decimals. */
export const money: ValidatorFn = amountWithin(MAX_MONEY, 2);

/** A quantity of stock: at most {@link MAX_QUANTITY}, at most 3 decimals. */
export const quantity: ValidatorFn = amountWithin(MAX_QUANTITY, 3);

/** The same limit check as {@link amountWithin} for a plain number, as a sentence, or null when it fits. */
export function amountLimitMessage(value: number, max: number, places: number): string | null {
  const errors = amountWithin(max, places)({ value } as AbstractControl);
  return errors ? validationMessage({ errors } as AbstractControl) : null;
}

/** The `yyyy-mm-dd` of today in the browser's time zone. */
export function todayInput(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A `yyyy-mm-dd` date that is today or later. An empty value passes. Error: `pastDate`. */
export function notInPast(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value : '';
  return value !== '' && value < todayInput() ? { pastDate: true } : null;
}

/** Group validator: the confirmation must equal the password. An empty confirmation is left to `required`. Error: `mismatch`. */
export function matchingPasswords(passwordKey: string, confirmKey: string): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const confirm = group.get(confirmKey)?.value;
    if (!confirm) {
      return null;
    }
    return group.get(passwordKey)?.value === confirm ? null : { mismatch: true };
  };
}

/**
 * The first problem of a control as a sentence for the person filling the form, or null when it is valid.
 * Forms with a rule of their own (a GSTIN pattern, a percentage limit) answer that first and fall back to this.
 */
export function validationMessage(control: AbstractControl | null | undefined): string | null {
  const errors = control?.errors;
  if (!errors) {
    return null;
  }
  if (errors['required']) {
    return 'This field is required.';
  }
  if (errors['email']) {
    return 'Enter a valid email address.';
  }
  if (errors['phone']) {
    return 'Enter a 10-digit phone number. A +91 in front is fine.';
  }
  if (errors['minlength']) {
    return `Use at least ${errors['minlength'].requiredLength} characters.`;
  }
  if (errors['maxlength']) {
    return `Use ${errors['maxlength'].requiredLength} characters at most.`;
  }
  if (errors['min']) {
    return errors['min'].min === 0 ? 'Cannot be negative.' : `Enter ${errors['min'].min} or more.`;
  }
  if (errors['max']) {
    return `Enter ${errors['max'].max} or less.`;
  }
  if (errors['tooLarge']) {
    return `Too large. The most allowed is ${Number(errors['tooLarge'].max).toLocaleString('en-IN')}.`;
  }
  if (errors['decimals']) {
    return errors['decimals'].places === 0
      ? 'Use a whole number.'
      : `Use at most ${errors['decimals'].places} decimal places.`;
  }
  if (errors['pastDate']) {
    return 'Choose today or a later date.';
  }
  if (errors['mismatch']) {
    return 'Passwords do not match.';
  }
  return null;
}
