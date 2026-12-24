import { UntypedFormControl, FormGroupDirective, NgForm } from '@angular/forms';

/**
 * Error when invalid control is dirty, touched, or submitted.
 * @author AlokeT
 */
export class FormErrorStateMatcher {
  isErrorState(control: UntypedFormControl | null, form: FormGroupDirective | NgForm | null): boolean {
    const isSubmitted = form && form.submitted;
    return !!(control && control.invalid && (control.dirty || control.touched || isSubmitted));
  }
}
