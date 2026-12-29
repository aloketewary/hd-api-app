import { Component, OnInit, Inject, Input, ChangeDetectionStrategy } from '@angular/core';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { L10N_LOCALE, L10nLocale } from 'angular-l10n';
import { isNullOrUndefined } from '../../util/app-util';

@Component({
    selector: 'app-common-confirm-dialog',
    templateUrl: './common-confirm-dialog.component.html',
    styleUrls: ['./common-confirm-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CommonConfirmDialogComponent implements OnInit {
  @Input() public title: string;
  @Input() public message: string;
  @Input() public svgIconName: string;
  @Input() public okButton: string;
  @Input() public cancelButton: string;
  @Input() public theme: string;
  messageList: string[];
  cancelSeverity: 'secondary' | 'danger';
  okSeverity: 'primary' | 'danger';
  @Input() isAlert: boolean;
  @Input() isAccessEnabled: boolean;
  @Input() isThemeAvailable: boolean;
  constructor(
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    public dialogRef: DynamicDialogRef) { }

  ngOnInit(): void {
    this.svgIconName = this.svgIconName || 'delete-alert';
    this.okSeverity = this.svgIconName === 'delete-alert' ? 'danger' : 'primary';
    this.cancelSeverity = this.svgIconName === 'delete-alert' ? 'secondary' : 'danger';
    if (this.message) {
      this.messageList = this.message.split('^');
    }
  }

}
