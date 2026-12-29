import { Component } from '@angular/core';

@Component({
    selector: 'app-status-error',
    templateUrl: './status-error.component.html',
    standalone: false
})
export class StatusErrorComponent {

  retry(): void {
    window.location.reload();
  }

}
