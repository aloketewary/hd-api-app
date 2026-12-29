import { Injectable, Type } from '@angular/core';
import { merge, Observable } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { DialogService } from '@openng/optimus-ui/dynamicdialog';

export interface AppDialogOptions {
  disableClose?: boolean;
  minWidth?: string;
  maxWidth?: string;
  minHeight?: string;
  maxHeight?: string;
  inputValues?: Record<string, unknown>;
}

export interface AppDialogRef {
  close(result?: unknown): void;
  afterClosed(): Observable<any>;
}

@Injectable({ providedIn: 'root' })
export class AppDialogService {
  constructor(private dialogService: DialogService) { }

  open<T>(component: Type<T>, options: AppDialogOptions = {}): AppDialogRef {
    const ref = this.dialogService.open(component, {
      inputValues: options.inputValues ?? {},
      closeOnEscape: !options.disableClose,
      dismissableMask: !options.disableClose,
      style: {
        minWidth: options.minWidth,
        maxWidth: options.maxWidth,
        minHeight: options.minHeight,
        maxHeight: options.maxHeight
      }
    });
    return {
      close: (result?: unknown) => ref?.close(result),
      afterClosed: () => merge(ref.onClose, ref.onDestroy.pipe(map(() => undefined))).pipe(take(1))
    };
  }

  closeAll(): void {
    this.dialogService.dialogComponentRefMap.forEach((_componentRef, ref) => ref.close());
  }
}
