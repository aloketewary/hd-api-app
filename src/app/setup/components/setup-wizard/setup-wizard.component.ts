import { Component } from '@angular/core';

@Component({
  selector: 'app-setup-wizard',
  templateUrl: './setup-wizard.component.html',
  styleUrls: ['./setup-wizard.component.scss'],
  standalone: false
})
export class SetupWizardComponent {
  state: 'form' | 'confirm-email' | 'sign-in' | 'finishing' | 'error' = 'form';
  errorMessage: string | null = null;
}
