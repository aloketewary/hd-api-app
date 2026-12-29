import { Injectable } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';

export interface SnackBarConfig {
  duration?: number;
  panelClass?: string;
  horizontalPosition?: 'start' | 'center' | 'end' | 'left' | 'right';
  verticalPosition?: 'top' | 'bottom';
}

@Injectable({ providedIn: 'root' })
export class SnackBarService {
  constructor(private messageService: MessageService) { }

  /** Takes the same arguments as the former Material snack bar open. action and panelClass are accepted but not rendered. */
  open(message: string, action?: string, config?: SnackBarConfig): void {
    this.messageService.add({ severity: 'info', detail: message || '', life: config?.duration ?? 5000 });
  }
}
