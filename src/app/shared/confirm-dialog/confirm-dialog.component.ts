import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { ConfirmService } from '../../core/confirm/confirm.service';
import { UI } from '../../core/ui';

/** The one confirmation dialog of a workspace. Opens when ConfirmService.ask() is called. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-confirm-dialog',
  imports: [DialogModule, ...UI],
  template: `
    @let ask = confirm.request();
    <p-dialog styleClass="tenant-dialog tenant-confirm" [header]="ask?.title ?? ''" [modal]="true" [draggable]="false"
      [visible]="!!ask" (visibleChange)="onVisibleChange($event)" [style]="{ width: '26rem', maxWidth: '95vw' }">
      <p class="confirm-message">{{ ask?.message }}</p>
      <ng-template pTemplate="footer">
        <p-button type="button" [label]="ask?.cancelLabel ?? 'Cancel'" severity="secondary" [outlined]="true" [autofocus]="true" (onClick)="confirm.answer(false)" />
        <p-button type="button" [label]="ask?.confirmLabel ?? 'Confirm'" [severity]="ask?.danger ? 'danger' : undefined"
          (onClick)="confirm.answer(true)" />
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .confirm-message {
      margin: 0;
      line-height: 1.5;
      color: var(--p-text-muted-color);
    }
  `
})
export class ConfirmDialogComponent {
  readonly confirm = inject(ConfirmService);

  onVisibleChange(visible: boolean): void {
    if (!visible) {
      this.confirm.answer(false);
    }
  }
}
