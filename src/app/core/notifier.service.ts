import { Injectable, inject } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';

/**
 * Short toast messages. Errors stay on screen longer than confirmations.
 */
@Injectable({ providedIn: 'root' })
export class Notifier {
  private readonly messages = inject(MessageService);

  info(detail: string): void {
    this.messages.add({ severity: 'info', detail, life: 5000 });
  }

  error(detail: string): void {
    this.messages.add({ severity: 'error', detail, life: 8000 });
  }
}
