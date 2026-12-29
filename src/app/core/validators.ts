import { AbstractControl, ValidationErrors, Validators } from '@angular/forms';

/**
 * Email check that ignores spaces around the address. Phone keyboards often add a trailing space,
 * and the forms trim the value before sending it anyway.
 */
export function trimmedEmail(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : control.value;
  return Validators.email({ value } as AbstractControl);
}
