import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** Label of the confirming button. Defaults to "Confirm". */
  confirmLabel?: string;
  /** Label of the cancelling button. Defaults to "Cancel". */
  cancelLabel?: string;
  /** Styles the confirming button as destructive. */
  danger?: boolean;
}

export interface ConfirmRequest extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

/**
 * Asks the person to confirm an action in a themed dialog instead of the browser's confirm().
 * `ask()` resolves true on confirm and false on cancel, Escape or closing the dialog.
 * The dialog itself is <app-confirm-dialog>, placed once in the workspace shell.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly request = signal<ConfirmRequest | null>(null);

  ask(options: ConfirmOptions): Promise<boolean> {
    this.request()?.resolve(false);
    return new Promise<boolean>(resolve => {
      this.request.set({ ...options, resolve });
    });
  }

  answer(confirmed: boolean): void {
    const current = this.request();
    if (current) {
      this.request.set(null);
      current.resolve(confirmed);
    }
  }
}
